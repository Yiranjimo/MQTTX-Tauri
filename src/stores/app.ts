// Central app store: orchestrates connections, subscriptions, message flow,
// settings and MQTT bridge events.
import { create } from 'zustand'
import { v4 as uuid } from 'uuid'
import { message as antdMessage } from 'antd'
import type {
  AppSettings,
  Collection,
  ConnState,
  Connection,
  Message,
  PayloadFormat,
  PublishMqtt5Props,
  QoS,
  SchemaItem,
  Script,
  Subscription,
} from '../types'
import { defaultSettings } from '../types'
import * as db from '../services/db'
import * as mqtt from '../services/mqtt'
import { appLog, loadSettings, saveSettings } from '../services/settings'
import { base64ToBytes, bytesToBase64, encodePayload } from '../services/codec'

interface TrafficPoint {
  time: number
  received: number
  published: number
}

interface AppState {
  ready: boolean
  settings: AppSettings
  collections: Collection[]
  connections: Connection[]
  activeConnectionId: string | null
  connStates: Record<string, ConnState>
  subscriptions: Record<string, Subscription[]>
  messages: Record<string, Message[]>
  traffic: Record<string, TrafficPoint[]>
  scripts: Script[]
  schemas: SchemaItem[]
  activeScriptId: string | null // script applied to publish/receive
  timedTasks: Record<string, number> // connectionId -> interval handle

  init(): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>

  setActiveConnection(id: string | null): void
  upsertConnection(conn: Connection): Promise<void>
  removeConnection(id: string): Promise<void>
  addCollection(name: string): Promise<void>
  removeCollection(id: string): Promise<void>

  connect(id: string): Promise<void>
  disconnect(id: string): Promise<void>

  addSubscription(sub: Subscription): Promise<void>
  updateSubscription(oldSub: Subscription, next: Subscription): Promise<void>
  removeSubscription(sub: Subscription): Promise<void>
  toggleSubscription(sub: Subscription): Promise<void>

  publish(
    connectionId: string,
    topic: string,
    payloadText: string,
    format: PayloadFormat,
    qos: QoS,
    retain: boolean,
    props?: PublishMqtt5Props,
  ): Promise<void>
  loadMessages(connectionId: string): Promise<void>
  loadMoreMessages(connectionId: string): Promise<void>
  clearHistory(connectionId: string): Promise<void>
  removeMessage(connectionId: string, messageId: string): Promise<void>

  startTimedPublish(
    connectionId: string,
    intervalSec: number,
    topic: string,
    payloadText: string,
    format: PayloadFormat,
    qos: QoS,
    retain: boolean,
  ): void
  stopTimedPublish(connectionId: string): void

  upsertScript(s: Script): Promise<void>
  removeScript(id: string): Promise<void>
  setActiveScript(id: string | null): void
  upsertSchema(s: SchemaItem): Promise<void>
  removeSchema(id: string): Promise<void>

  reloadAll(): Promise<void>
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  settings: { ...defaultSettings },
  collections: [],
  connections: [],
  activeConnectionId: null,
  connStates: {},
  subscriptions: {},
  messages: {},
  traffic: {},
  scripts: [],
  schemas: [],
  activeScriptId: null,
  timedTasks: {},

  async init() {
    await db.initDb()
    const settings = await loadSettings()
    mqtt.setMqttHandlers({
      onConnected: ({ connectionId }) => {
        set((s) => ({ connStates: { ...s.connStates, [connectionId]: 'connected' } }))
        appLog('info', `[${connectionId}] connected`)
        // restore subscriptions
        const { settings, subscriptions } = get()
        if (settings.autoResub) {
          for (const sub of subscriptions[connectionId] ?? []) {
            if (sub.enabled) void mqtt.mqttSubscribe(connectionId, sub).catch(() => undefined)
          }
        }
      },
      onDisconnected: ({ connectionId }) => {
        set((s) => ({ connStates: { ...s.connStates, [connectionId]: 'disconnected' } }))
        appLog('info', `[${connectionId}] disconnected`)
      },
      onError: ({ connectionId, error }) => {
        appLog('error', `[${connectionId}] ${error ?? 'unknown error'}`)
      },
      onMessage: (e) => {
        const msg: Message = {
          id: uuid(),
          connectionId: e.connectionId,
          type: 'received',
          topic: e.topic,
          payload: e.payload,
          payloadFormat: 'plaintext',
          qos: e.qos,
          retain: e.retain,
          dup: e.dup,
          properties: e.properties,
          createdAt: e.timestamp,
        }
        void db.saveMessage(msg)
        set((s) => {
          const list = s.messages[e.connectionId] ?? []
          const bytes = base64ToBytes(e.payload).length
          const points = s.traffic[e.connectionId] ?? []
          return {
            messages: { ...s.messages, [e.connectionId]: [...list, msg] },
            traffic: {
              ...s.traffic,
              [e.connectionId]: [
                ...points.slice(-299),
                { time: Date.now(), received: bytes, published: 0 },
              ],
            },
          }
        })
      },
    })
    await mqtt.startMqttListeners()
    await get().reloadAll()
    set({ settings, ready: true })
  },

  async reloadAll() {
    const [collections, connections, scripts, schemas] = await Promise.all([
      db.listCollections(),
      db.listConnections(),
      db.listScripts(),
      db.listSchemas(),
    ])
    const subscriptions: Record<string, Subscription[]> = {}
    for (const c of connections) {
      subscriptions[c.id] = await db.listSubscriptions(c.id)
    }
    set({ collections, connections, scripts, schemas, subscriptions })
  },

  async updateSettings(patch) {
    const settings = { ...get().settings, ...patch }
    set({ settings })
    await saveSettings(settings)
  },

  setActiveConnection(id) {
    set({ activeConnectionId: id })
    if (id && !get().messages[id]) void get().loadMessages(id)
  },

  async upsertConnection(conn) {
    await db.saveConnection(conn)
    const connections = await db.listConnections()
    const subs = await db.listSubscriptions(conn.id)
    set((s) => ({
      connections,
      subscriptions: { ...s.subscriptions, [conn.id]: subs },
    }))
  },

  async removeConnection(id) {
    await get().disconnect(id)
    await db.deleteConnection(id)
    set((s) => ({
      connections: s.connections.filter((c) => c.id !== id),
      activeConnectionId: s.activeConnectionId === id ? null : s.activeConnectionId,
    }))
  },

  async addCollection(name) {
    const c: Collection = { id: uuid(), name, parentId: null, orderNo: Date.now() }
    await db.saveCollection(c)
    set((s) => ({ collections: [...s.collections, c] }))
  },

  async removeCollection(id) {
    await db.deleteCollection(id)
    await get().reloadAll()
  },

  async connect(id) {
    const conn = get().connections.find((c) => c.id === id)
    if (!conn) return
    set((s) => ({ connStates: { ...s.connStates, [id]: 'connecting' } }))
    try {
      await mqtt.mqttConnect(conn, get().settings.maxReconnectTimes)
    } catch (e) {
      set((s) => ({ connStates: { ...s.connStates, [id]: 'disconnected' } }))
      appLog('error', `[${conn.name}] connect failed: ${String(e)}`)
      antdMessage.error(String(e))
    }
  },

  async disconnect(id) {
    get().stopTimedPublish(id)
    try {
      await mqtt.mqttDisconnect(id)
    } catch {
      // already closed
    }
    set((s) => ({ connStates: { ...s.connStates, [id]: 'disconnected' } }))
  },

  async addSubscription(sub) {
    await db.saveSubscription(sub)
    set((s) => ({
      subscriptions: {
        ...s.subscriptions,
        [sub.connectionId]: [
          ...(s.subscriptions[sub.connectionId] ?? []).filter((x) => x.id !== sub.id),
          sub,
        ],
      },
    }))
    if (get().connStates[sub.connectionId] === 'connected' && sub.enabled) {
      await mqtt.mqttSubscribe(sub.connectionId, sub)
    }
  },

  async updateSubscription(oldSub, next) {
    const connected = get().connStates[next.connectionId] === 'connected'
    if (connected && oldSub.enabled) {
      await mqtt.mqttUnsubscribe(oldSub.connectionId, oldSub.topic).catch(() => undefined)
    }
    await db.saveSubscription(next)
    set((s) => ({
      subscriptions: {
        ...s.subscriptions,
        [next.connectionId]: (s.subscriptions[next.connectionId] ?? []).map((x) =>
          x.id === next.id ? next : x,
        ),
      },
    }))
    if (connected && next.enabled) {
      await mqtt.mqttSubscribe(next.connectionId, next)
    }
  },

  async removeSubscription(sub) {
    await db.deleteSubscription(sub.id)
    set((s) => ({
      subscriptions: {
        ...s.subscriptions,
        [sub.connectionId]: (s.subscriptions[sub.connectionId] ?? []).filter(
          (x) => x.id !== sub.id,
        ),
      },
    }))
    if (get().connStates[sub.connectionId] === 'connected') {
      await mqtt.mqttUnsubscribe(sub.connectionId, sub.topic).catch(() => undefined)
    }
  },

  async toggleSubscription(sub) {
    const next = { ...sub, enabled: !sub.enabled }
    await db.saveSubscription(next)
    set((s) => ({
      subscriptions: {
        ...s.subscriptions,
        [sub.connectionId]: (s.subscriptions[sub.connectionId] ?? []).map((x) =>
          x.id === sub.id ? next : x,
        ),
      },
    }))
    if (get().connStates[sub.connectionId] === 'connected') {
      if (next.enabled) await mqtt.mqttSubscribe(sub.connectionId, next)
      else await mqtt.mqttUnsubscribe(sub.connectionId, sub.topic).catch(() => undefined)
    }
  },

  async publish(connectionId, topic, payloadText, format, qos, retain, props) {
    const bytes = encodePayload(payloadText, format)
    const b64 = bytesToBase64(bytes)
    await mqtt.mqttPublish(connectionId, topic, b64, qos, retain, props)
    const msg: Message = {
      id: uuid(),
      connectionId,
      type: 'published',
      topic,
      payload: b64,
      payloadFormat: format,
      qos,
      retain,
      dup: false,
      properties: props ? { ...props } : null,
      createdAt: Date.now(),
    }
    void db.saveMessage(msg)
    set((s) => {
      const points = s.traffic[connectionId] ?? []
      return {
        messages: {
          ...s.messages,
          [connectionId]: [...(s.messages[connectionId] ?? []), msg],
        },
        traffic: {
          ...s.traffic,
          [connectionId]: [
            ...points.slice(-299),
            { time: Date.now(), received: 0, published: bytes.length },
          ],
        },
      }
    })
  },

  async loadMessages(connectionId) {
    const list = await db.listMessages(connectionId, 200)
    set((s) => ({ messages: { ...s.messages, [connectionId]: list } }))
  },

  async loadMoreMessages(connectionId) {
    const current = get().messages[connectionId] ?? []
    const oldest = current[0]?.createdAt
    if (!oldest) return
    const more = await db.listMessages(connectionId, 200, oldest)
    if (more.length === 0) return
    set((s) => ({
      messages: { ...s.messages, [connectionId]: [...more, ...current] },
    }))
  },

  async clearHistory(connectionId) {
    await db.clearMessages(connectionId)
    set((s) => ({ messages: { ...s.messages, [connectionId]: [] } }))
  },

  async removeMessage(connectionId, messageId) {
    await db.deleteMessage(messageId)
    set((s) => ({
      messages: {
        ...s.messages,
        [connectionId]: (s.messages[connectionId] ?? []).filter((m) => m.id !== messageId),
      },
    }))
  },

  startTimedPublish(connectionId, intervalSec, topic, payloadText, format, qos, retain) {
    get().stopTimedPublish(connectionId)
    const handle = window.setInterval(() => {
      void get()
        .publish(connectionId, topic, payloadText, format, qos, retain)
        .catch((e) => {
          appLog('error', `timed publish failed: ${String(e)}`)
          get().stopTimedPublish(connectionId)
        })
    }, Math.max(1, intervalSec) * 1000)
    set((s) => ({ timedTasks: { ...s.timedTasks, [connectionId]: handle } }))
  },

  stopTimedPublish(connectionId) {
    const handle = get().timedTasks[connectionId]
    if (handle) {
      window.clearInterval(handle)
      set((s) => {
        const t = { ...s.timedTasks }
        delete t[connectionId]
        return { timedTasks: t }
      })
    }
  },

  async upsertScript(s) {
    await db.saveScript(s)
    set((st) => ({
      scripts: [...st.scripts.filter((x) => x.id !== s.id), s],
    }))
  },

  async removeScript(id) {
    await db.deleteScript(id)
    set((st) => ({
      scripts: st.scripts.filter((x) => x.id !== id),
      activeScriptId: st.activeScriptId === id ? null : st.activeScriptId,
    }))
  },

  setActiveScript(id) {
    set({ activeScriptId: id })
  },

  async upsertSchema(s) {
    await db.saveSchema(s)
    set((st) => ({
      schemas: [...st.schemas.filter((x) => x.id !== s.id), s],
    }))
  },

  async removeSchema(id) {
    await db.deleteSchema(id)
    set((st) => ({ schemas: st.schemas.filter((x) => x.id !== id) }))
  },
}))
