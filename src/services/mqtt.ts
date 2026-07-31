// Bridge to the Rust MQTT backend (Tauri commands + events), with a mock
// implementation for plain-browser smoke testing.
import type {
  Connection,
  PublishMqtt5Props,
  QoS,
  Subscription,
} from '../types'
import { isTauri } from './db'

export interface MqttMessageEvent {
  connectionId: string
  topic: string
  payload: string // base64
  qos: QoS
  retain: boolean
  dup: boolean
  properties: Record<string, unknown> | null
  timestamp: number
}

export interface MqttStatusEvent {
  connectionId: string
  error?: string
  reconnecting?: boolean
}

type Handlers = {
  onConnected?: (e: MqttStatusEvent) => void
  onDisconnected?: (e: MqttStatusEvent) => void
  onMessage?: (e: MqttMessageEvent) => void
  onError?: (e: MqttStatusEvent) => void
}

const handlers: Handlers = {}
let listening = false

export function setMqttHandlers(h: Handlers): void {
  Object.assign(handlers, h)
}

export async function startMqttListeners(): Promise<void> {
  if (listening) return
  listening = true
  if (!isTauri) return
  const { listen } = await import('@tauri-apps/api/event')
  await listen<MqttStatusEvent>('mqtt:connected', (e) => handlers.onConnected?.(e.payload))
  await listen<MqttStatusEvent>('mqtt:disconnected', (e) => handlers.onDisconnected?.(e.payload))
  await listen<MqttMessageEvent>('mqtt:message', (e) => handlers.onMessage?.(e.payload))
  await listen<MqttStatusEvent>('mqtt:error', (e) => handlers.onError?.(e.payload))
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

// In-browser mock: fake connect + local echo publish so the UI flow is testable.
const mockConnected = new Set<string>()
const mockSubs = new Map<string, string[]>()

function topicMatches(filter: string, topic: string): boolean {
  const f = filter.split('/')
  const t = topic.split('/')
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return true
    if (f[i] === '+') continue
    if (f[i] !== t[i]) return false
  }
  return f.length === t.length
}
export { topicMatches }

export async function mqttConnect(conn: Connection, maxReconnectTimes = 10): Promise<void> {
  if (!isTauri) {
    await new Promise((r) => setTimeout(r, 300))
    mockConnected.add(conn.id)
    handlers.onConnected?.({ connectionId: conn.id })
    return
  }
  await invoke('mqtt_connect', {
    options: {
      id: conn.id,
      protocol: conn.protocol,
      host: conn.host,
      port: conn.port,
      path: conn.path,
      clientId: conn.clientId,
      mqttVersion: conn.mqttVersion,
      username: conn.username || null,
      password: conn.password || null,
      keepalive: conn.keepalive,
      cleanStart: conn.cleanStart,
      connectTimeout: conn.connectTimeout,
      autoReconnect: conn.autoReconnect,
      reconnectPeriod: conn.reconnectPeriod,
      maxReconnectTimes,
      ssl: conn.ssl.enabled
        ? {
            enabled: true,
            verifyServer: conn.ssl.verifyServer,
            caPath: conn.ssl.caPath || null,
            certPath: conn.ssl.certPath || null,
            keyPath: conn.ssl.keyPath || null,
            alpn: conn.ssl.alpn?.length ? conn.ssl.alpn : null,
          }
        : null,
      will: conn.will?.topic ? conn.will : null,
      properties: conn.mqttVersion === '5.0' ? conn.properties : null,
    },
  })
}

export async function mqttDisconnect(id: string): Promise<void> {
  if (!isTauri) {
    mockConnected.delete(id)
    handlers.onDisconnected?.({ connectionId: id })
    return
  }
  await invoke('mqtt_disconnect', { id })
}

export async function mqttPublish(
  id: string,
  topic: string,
  payloadB64: string,
  qos: QoS,
  retain: boolean,
  properties?: PublishMqtt5Props,
): Promise<void> {
  if (!isTauri) {
    if (!mockConnected.has(id)) throw new Error('not connected')
    // Echo back to matching mock subscriptions
    const subs = mockSubs.get(id) ?? []
    if (subs.some((f) => topicMatches(f, topic))) {
      setTimeout(() => {
        handlers.onMessage?.({
          connectionId: id,
          topic,
          payload: payloadB64,
          qos,
          retain,
          dup: false,
          properties: null,
          timestamp: Date.now(),
        })
      }, 120)
    }
    return
  }
  await invoke('mqtt_publish', {
    options: {
      id,
      topic,
      payload: payloadB64,
      qos,
      retain,
      properties: properties ?? null,
    },
  })
}

export async function mqttSubscribe(id: string, sub: Subscription): Promise<void> {
  if (!isTauri) {
    if (!mockConnected.has(id)) throw new Error('not connected')
    mockSubs.set(id, [...(mockSubs.get(id) ?? []), sub.topic])
    return
  }
  await invoke('mqtt_subscribe', {
    options: {
      id,
      topic: sub.topic,
      qos: sub.qos,
      noLocal: sub.noLocal,
      retainAsPublished: sub.retainAsPublished,
      retainHandling: sub.retainHandling,
      subscriptionIdentifier: sub.subscriptionIdentifier,
    },
  })
}

export async function mqttUnsubscribe(id: string, topic: string): Promise<void> {
  if (!isTauri) {
    mockSubs.set(id, (mockSubs.get(id) ?? []).filter((t) => t !== topic))
    return
  }
  await invoke('mqtt_unsubscribe', { id, topic })
}

export async function mqttConnectedIds(): Promise<string[]> {
  if (!isTauri) return [...mockConnected]
  return invoke<string[]>('mqtt_connected_ids')
}
