// Main 3-pane connections workspace: list | message flow | subscriptions
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  App as AntApp,
  Badge,
  Button,
  Checkbox,
  ColorPicker,
  Dropdown,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Popover,
  Radio,
  Segmented,
  Select,
  Space,
  Tag,
  Tooltip,
} from 'antd'
import {
  AreaChartOutlined,
  ClearOutlined,
  ControlOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExportOutlined,
  FolderAddOutlined,
  MoreOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  SendOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { v4 as uuid } from 'uuid'
import type { InputRef } from 'antd'
import CodeMirror from '@uiw/react-codemirror'
import { json as cmJson } from '@codemirror/lang-json'
import { keymap } from '@codemirror/view'
import { Prec } from '@codemirror/state'
import { useApp } from '../stores/app'
import type { Connection, Message, PayloadFormat, PublishMqtt5Props, QoS, Subscription } from '../types'
import { bytesToBase64, renderBase64Payload } from '../services/codec'
import { runScript } from '../services/script'
import { exportMessages, exportToFile, importFromFile, type ExchangeFormat } from '../services/exchange'
import { topicMatches } from '../services/mqtt'
import { isTauri, listAllMessages } from '../services/db'
import ConnectionForm from '../components/ConnectionForm'
import TrafficModal from '../components/TrafficModal'

const FORMATS: PayloadFormat[] = ['plaintext', 'json', 'base64', 'hex', 'cbor', 'msgpack']

function MessageBubble({
  msg,
  viewFormat,
  accentColor,
  onCopyTopic,
  onDelete,
}: {
  msg: Message
  viewFormat: PayloadFormat
  accentColor?: string
  onCopyTopic: (topic: string) => void
  onDelete: () => void
}) {
  const text = useMemo(() => {
    try {
      return renderBase64Payload(msg.payload, viewFormat)
    } catch (e) {
      return `[decode error] ${String(e)}`
    }
  }, [msg.payload, viewFormat])
  return (
    <div className={`msg-wrapper ${msg.type}`}>
      <div
        className={`msg-bubble ${msg.type}`}
        style={accentColor ? { borderLeft: `3px solid ${accentColor}` } : undefined}
      >
        <div className="msg-meta">
          <span className="msg-topic-label">Topic: </span>
          <span
            className="msg-topic"
            style={accentColor ? { color: accentColor } : undefined}
            onClick={() => onCopyTopic(msg.topic)}
          >
            {msg.topic}
          </span>
          <span className="msg-qos">QoS: {msg.qos}</span>
          {msg.retain && <Tag color="orange">Retain</Tag>}
          {msg.dup && <Tag>Dup</Tag>}
          <Button
            className="msg-del"
            size="small"
            type="text"
            danger
            icon={<DeleteOutlined />}
            onClick={onDelete}
          />
        </div>
        <pre className="msg-payload">{text}</pre>
        {msg.properties && (() => {
          const meaningful = Object.entries(msg.properties).filter(
            ([, v]) => v !== null && v !== undefined && v !== '' && v !== false && v !== 0
              && !(Array.isArray(v) && v.length === 0),
          )
          if (meaningful.length === 0) return null
          return (
            <div className="msg-meta" style={{ marginTop: 4 }}>
              {meaningful.map(([k, v]) => (
                <span key={k}>
                  {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                </span>
              ))}
            </div>
          )
        })()}
      </div>
      <div className="msg-time">
        {new Date(msg.createdAt).toLocaleString('sv-SE').replace(' ', ' ')}
        .{String(msg.createdAt % 1000).padStart(3, '0')}
      </div>
    </div>
  )
}

export default function ConnectionsPage() {
  const { t } = useTranslation()
  const { message: toast } = AntApp.useApp()
  const {
    connections,
    collections,
    activeConnectionId,
    connStates,
    subscriptions,
    messages,
    settings,
    timedTasks,
    scripts,
    activeScriptId,
  } = useApp()
  const store = useApp()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Connection | null>(null)
  const [trafficOpen, setTrafficOpen] = useState(false)
  const [searchTopic, setSearchTopic] = useState('')
  const [searchPayload, setSearchPayload] = useState('')
  const [topicFilter, setTopicFilter] = useState<string | null>(null)
  const [typeFilter, setTypeFilter] = useState<'all' | 'received' | 'published'>('all')
  const [viewFormat, setViewFormat] = useState<PayloadFormat>('plaintext')
  const searchRef = useRef<InputRef>(null)

  // publish state
  const [pubTopic, setPubTopic] = useState('testtopic/1')
  const [pubPayload, setPubPayload] = useState('{\n  "msg": "hello"\n}')
  const [pubFormat, setPubFormat] = useState<PayloadFormat>('json')
  const [pubQos, setPubQos] = useState<QoS>(0)
  const [pubRetain, setPubRetain] = useState(false)
  const [timedOpen, setTimedOpen] = useState(false)
  const [timedInterval, setTimedInterval] = useState(5)
  // MQTT 5.0 publish properties
  const [propContentType, setPropContentType] = useState('')
  const [propResponseTopic, setPropResponseTopic] = useState('')
  const [propCorrelation, setPropCorrelation] = useState('')
  const [propExpiry, setPropExpiry] = useState<number | null>(null)
  const [propTopicAlias, setPropTopicAlias] = useState<number | null>(null)
  const [propUserProps, setPropUserProps] = useState('')
  const [propPfi, setPropPfi] = useState(false)

  // subscription modal state (add & edit share one dialog, like original MQTTX)
  const [editSub, setEditSub] = useState<Subscription | null>(null)
  const [isNewSub, setIsNewSub] = useState(false)
  const editOriginal = useRef<Subscription | null>(null)

  const flowRef = useRef<HTMLDivElement>(null)
  const active = connections.find((c) => c.id === activeConnectionId) ?? null
  const state = active ? (connStates[active.id] ?? 'disconnected') : 'disconnected'
  const msgs = active ? (messages[active.id] ?? []) : []
  const subs = active ? (subscriptions[active.id] ?? []) : []
  const timedRunning = active ? !!timedTasks[active.id] : false

  const filteredMsgs = useMemo(() => {
    let list = msgs
    if (typeFilter !== 'all') list = list.filter((m) => m.type === typeFilter)
    if (topicFilter) list = list.filter((m) => topicMatches(topicFilter, m.topic))
    if (searchTopic) {
      const q = searchTopic.toLowerCase()
      list = list.filter((m) => m.topic.toLowerCase().includes(q))
    }
    if (searchPayload) {
      const q = searchPayload.toLowerCase()
      list = list.filter((m) => {
        try {
          return renderBase64Payload(m.payload, 'plaintext').toLowerCase().includes(q)
        } catch {
          return false
        }
      })
    }
    return list
  }, [msgs, typeFilter, topicFilter, searchTopic, searchPayload])

  useEffect(() => {
    setTopicFilter(null)
  }, [activeConnectionId])

  // Ctrl/Cmd+F focuses the topic search box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (settings.autoScroll && flowRef.current) {
      flowRef.current.scrollTop = flowRef.current.scrollHeight
    }
  }, [filteredMsgs.length, settings.autoScroll])

  const copyText = async (text: string) => {
    await navigator.clipboard.writeText(text)
    toast.success(t('copied'))
  }

  /** Accent color for received messages: first subscription whose filter matches. */
  const accentFor = (m: Message): string | undefined =>
    m.type === 'received' ? subs.find((s) => topicMatches(s.topic, m.topic))?.color : undefined

  const buildPubProps = (): PublishMqtt5Props | undefined => {
    if (!active || active.mqttVersion !== '5.0') return undefined
    const userProperties = propUserProps
      .split('\n')
      .map((l) => l.split(':'))
      .filter((p) => p.length >= 2 && p[0].trim())
      .map((p) => [p[0].trim(), p.slice(1).join(':').trim()] as [string, string])
    const props: PublishMqtt5Props = {
      contentType: propContentType || undefined,
      responseTopic: propResponseTopic || undefined,
      correlationData: propCorrelation
        ? bytesToBase64(new TextEncoder().encode(propCorrelation))
        : undefined,
      messageExpiryInterval: propExpiry ?? undefined,
      topicAlias: propTopicAlias ?? undefined,
      payloadFormatIndicator: propPfi || undefined,
      userProperties: userProperties.length ? userProperties : undefined,
    }
    return Object.values(props).some((v) => v !== undefined) ? props : undefined
  }

  const doPublish = async () => {
    if (!active) return
    if (!pubTopic) return void toast.warning(t('topicRequired'))
    if (state !== 'connected') return void toast.warning(t('notConnected'))
    try {
      let payload = pubPayload
      if (activeScriptId) {
        const script = scripts.find((s) => s.id === activeScriptId)
        if (script) payload = runScript(script.content, payload, 'publish')
      }
      await store.publish(active.id, pubTopic, payload, pubFormat, pubQos, pubRetain, buildPubProps())
    } catch (e) {
      toast.error(String(e))
    }
  }

  /** Generate a random hue-saturated color for new subscriptions (like MQTTX). */
  const randomSubColor = () => {
    const h = Math.floor(Math.random() * 360)
    const s = 60 + Math.floor(Math.random() * 25) // 60-85%
    const l = 55 + Math.floor(Math.random() * 20) // 55-75%
    // Convert HSL to hex
    const hslToHex = (h: number, s: number, l: number) => {
      s /= 100
      l /= 100
      const a = s * Math.min(l, 1 - l)
      const f = (n: number) => {
        const k = (n + h / 30) % 12
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)
        return Math.round(255 * color).toString(16).padStart(2, '0')
      }
      return `#${f(0)}${f(8)}${f(4)}`
    }
    return hslToHex(h, s, l)
  }

  const openNewSub = () => {
    if (!active) return
    if (state !== 'connected') {
      toast.warning(t('notConnected'))
      return
    }
    setIsNewSub(true)
    editOriginal.current = null
    setEditSub({
      id: '',
      connectionId: active.id,
      topic: '',
      qos: 0,
      alias: '',
      color: randomSubColor(),
      noLocal: false,
      retainAsPublished: false,
      retainHandling: 0,
      subscriptionIdentifier: null,
      enabled: true,
    })
  }

  const submitSubModal = async () => {
    if (!active || !editSub || !editSub.topic.trim()) return
    try {
      if (isNewSub) {
        // Comma-separated batch subscribe; aliases map by position
        const topics = editSub.topic.split(',').map((s) => s.trim()).filter(Boolean)
        const aliases = editSub.alias.split(',').map((s) => s.trim())
        // Check for duplicates against existing subscriptions
        const existing = new Set(subs.map((s) => s.topic))
        const duplicates = topics.filter((t) => existing.has(t))
        if (duplicates.length > 0) {
          toast.warning(`${t('duplicateTopic')}: ${duplicates.join(', ')}`)
          return
        }
        for (let i = 0; i < topics.length; i++) {
          await store.addSubscription({
            ...editSub,
            id: uuid(),
            topic: topics[i],
            alias: aliases[i] ?? '',
            color: randomSubColor(),
          })
        }
      } else if (editOriginal.current) {
        // When editing, check duplicate only if topic changed
        const newTopic = editSub.topic.trim()
        if (newTopic !== editOriginal.current.topic) {
          const existing = subs.filter((s) => s.id !== editSub.id).map((s) => s.topic)
          if (existing.includes(newTopic)) {
            toast.warning(`${t('duplicateTopic')}: ${newTopic}`)
            return
          }
        }
        await store.updateSubscription(editOriginal.current, {
          ...editSub,
          topic: newTopic,
        })
      }
      setEditSub(null)
    } catch (e) {
      toast.error(String(e))
    }
  }

  const connMenu = (c: Connection) => ({
    items: [
      { key: 'edit', icon: <EditOutlined />, label: t('editConnection') },
      { key: 'dup', icon: <PlusOutlined />, label: t('duplicate') },
      ...(isTauri ? [{ key: 'newwin', icon: <ExportOutlined />, label: t('openInNewWindow') }] : []),
      { key: 'del', icon: <DeleteOutlined />, label: t('delete'), danger: true },
    ],
    onClick: ({ key, domEvent }: { key: string; domEvent: React.SyntheticEvent }) => {
      domEvent.stopPropagation()
      if (key === 'edit') {
        setEditing(c)
        setFormOpen(true)
      } else if (key === 'newwin') {
        void import('@tauri-apps/api/webviewWindow').then(({ WebviewWindow }) => {
          new WebviewWindow(`conn-${c.id.slice(0, 8)}-${Date.now()}`, {
            url: `/?conn=${c.id}`,
            title: `${c.name} - MQTTX Tauri`,
            width: 1100,
            height: 760,
          })
        })
      } else if (key === 'dup') {
        void store.upsertConnection({
          ...c,
          id: uuid(),
          name: `${c.name}_copy`,
          clientId: `mqttx_${Math.random().toString(16).slice(2, 10)}`,
          createdAt: Date.now(),
        })
      } else if (key === 'del') {
        Modal.confirm({
          title: t('confirmDelete'),
          onOk: () => store.removeConnection(c.id),
        })
      }
    },
  })

  const grouped = useMemo(() => {
    const noGroup = connections.filter((c) => !c.collectionId)
    return { noGroup }
  }, [connections])

  return (
    <div className="conn-page">
      {/* left: connection list */}
      <div className="conn-list-pane">
        <div className="conn-list-header">
          <b>{t('connections')}</b>
          <Space size={4}>
            <Tooltip title={t('importData')}>
              <Button
                size="small"
                type="text"
                icon={<UploadOutlined />}
                onClick={async () => {
                  const data = await importFromFile()
                  if (!data) return
                  for (const c of data.connections) await store.upsertConnection(c)
                  for (const s of data.subscriptions) await store.addSubscription(s)
                  toast.success('OK')
                }}
              />
            </Tooltip>
            <Tooltip title={t('exportData')}>
              <Dropdown
                menu={{
                  items: ['json', 'csv', 'xml', 'xlsx'].map((f) => ({ key: f, label: f.toUpperCase() })),
                  onClick: ({ key }) =>
                    void exportToFile(
                      {
                        connections,
                        subscriptions: Object.values(subscriptions).flat(),
                      },
                      key as 'json',
                    ),
                }}
              >
                <Button size="small" type="text" icon={<DownloadOutlined />} />
              </Dropdown>
            </Tooltip>
            <Tooltip title={t('newCollection')}>
              <Button
                size="small"
                type="text"
                icon={<FolderAddOutlined />}
                onClick={() => {
                  let name = ''
                  Modal.confirm({
                    title: t('newCollection'),
                    content: <Input onChange={(e) => (name = e.target.value)} />,
                    onOk: () => name && store.addCollection(name),
                  })
                }}
              />
            </Tooltip>
            <Button
              size="small"
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditing(null)
                setFormOpen(true)
              }}
            />
          </Space>
        </div>
        <div className="conn-list-body">
          {collections.map((col) => (
            <div key={col.id}>
              <div style={{ padding: '6px 8px', fontSize: 12, opacity: 0.6, display: 'flex', justifyContent: 'space-between' }}>
                <span>📁 {col.name}</span>
                <Popconfirm title={t('confirmDelete')} onConfirm={() => store.removeCollection(col.id)}>
                  <DeleteOutlined style={{ cursor: 'pointer' }} />
                </Popconfirm>
              </div>
              {connections
                .filter((c) => c.collectionId === col.id)
                .map((c) => (
                  <ConnItem key={c.id} c={c} />
                ))}
            </div>
          ))}
          {grouped.noGroup.map((c) => (
            <ConnItem key={c.id} c={c} />
          ))}
          {connections.length === 0 && (
            <Empty style={{ marginTop: 60 }} description={t('emptyConnectionTip')} />
          )}
        </div>
      </div>

      {/* middle: subscriptions of the active connection (MQTTX-style) */}
      {active && (
        <div className="sub-pane">
          <Button
            block
            type="dashed"
            icon={<PlusOutlined />}
            onClick={openNewSub}
            style={{ marginBottom: 10, flexShrink: 0 }}
          >
            {t('addSubscription')}
          </Button>
          <div className="sub-list">
            {subs.map((sub) => (
              <Dropdown
                key={sub.id}
                trigger={['contextMenu']}
                menu={{
                  items: [
                    { key: 'edit', icon: <EditOutlined style={{ color: '#34c388' }} />, label: <span style={{ color: '#34c388' }}>{t('editSubscription')}</span> },
                    {
                      key: 'toggle',
                      icon: sub.enabled
                        ? <PauseCircleOutlined style={{ color: '#ff4d4f' }} />
                        : <PlayCircleOutlined style={{ color: '#34c388' }} />,
                      label: sub.enabled ? t('disableSub') : t('enableSub'),
                    },
                  ],
                  onClick: ({ key }) => {
                    if (key === 'edit') {
                      setIsNewSub(false)
                      editOriginal.current = sub
                      setEditSub({ ...sub })
                    } else if (key === 'toggle') {
                      void store.toggleSubscription(sub)
                    }
                  },
                }}
              >
                <div
                  className={`sub-item ${topicFilter === sub.topic ? 'selected' : ''} ${!sub.enabled ? 'disabled' : ''}`}
                  style={{ background: topicFilter === sub.topic ? undefined : sub.enabled ? `${sub.color}18` : 'rgba(180,180,180,0.12)' }}
                  onClick={() => setTopicFilter((f) => (f === sub.topic ? null : sub.topic))}
                >
                  <div className="sub-color" style={{ background: sub.enabled ? sub.color : '#bfbfbf' }} />
                  <div className="sub-topic">
                    <span
                      className="sub-topic-text"
                      style={{ color: sub.enabled ? sub.color : '#bfbfbf' }}
                      title={sub.topic}
                      onClick={(e) => {
                        e.stopPropagation()
                        void copyText(sub.topic)
                      }}
                    >
                      {sub.alias || sub.topic}
                    </span>
                    <div>QoS {sub.qos}</div>
                  </div>
                  <span
                    className="sub-del"
                    onClick={(e) => {
                      e.stopPropagation()
                      void store.removeSubscription(sub)
                    }}
                  >
                    ×
                  </span>
                </div>
              </Dropdown>
            ))}
            {subs.length === 0 && (
              <div style={{ opacity: 0.4, fontSize: 12, textAlign: 'center', marginTop: 24 }}>
                {t('noSubscriptions')}
              </div>
            )}
          </div>
          <Badge
            status={state === 'connected' ? 'success' : 'default'}
            text={`${t(state)} · ${msgs.length} ${t('messages')}`}
          />
        </div>
      )}

      {/* right: message flow (chat) */}
      {active ? (
        <div className="flow-pane">
          <div className="flow-topbar">
            <div className="conn-title">
              <span className={`status-dot ${state}`} />
              <b className="conn-title-name">{active.name}</b>
              <span className="conn-title-addr">
                {active.protocol}://{active.host}:{active.port}
              </span>
            </div>
            {state === 'connected' ? (
              <Button size="small" danger onClick={() => store.disconnect(active.id)}>
                {t('disconnect')}
              </Button>
            ) : (
              <Button
                size="small"
                type="primary"
                loading={state === 'connecting'}
                onClick={() => store.connect(active.id)}
              >
                {t('connect')}
              </Button>
            )}
            <Input
              size="small"
              allowClear
              ref={searchRef}
              placeholder={t('searchByTopic')}
              className="topbar-search"
              style={{ marginLeft: 'auto' }}
              value={searchTopic}
              onChange={(e) => setSearchTopic(e.target.value)}
            />
            <Input
              size="small"
              allowClear
              placeholder={t('searchByPayload')}
              className="topbar-search"
              value={searchPayload}
              onChange={(e) => setSearchPayload(e.target.value)}
            />
            <Segmented
              size="small"
              value={typeFilter}
              onChange={(v) => setTypeFilter(v as 'all')}
              options={[
                { value: 'all', label: t('all') },
                { value: 'received', label: t('received') },
                { value: 'published', label: t('published') },
              ]}
            />
            <Select
              size="small"
              value={viewFormat}
              style={{ width: 100 }}
              onChange={setViewFormat}
              options={FORMATS.map((f) => ({ value: f, label: f }))}
            />
            <Dropdown
              menu={{
                items: [
                  { key: 'clear', icon: <ClearOutlined />, label: t('clearHistory') },
                  { key: 'traffic', icon: <AreaChartOutlined />, label: t('trafficStats') },
                  {
                    key: 'expmsg',
                    icon: <DownloadOutlined />,
                    label: t('exportMessages'),
                    children: ['json', 'csv', 'xml', 'xlsx'].map((f) => ({
                      key: `expmsg-${f}`,
                      label: f.toUpperCase(),
                    })),
                  },
                  {
                    key: 'script',
                    label: `${t('scripts')}: ${
                      scripts.find((s) => s.id === activeScriptId)?.name ?? '-'
                    }`,
                    children: [
                      { key: 'script-none', label: '-' },
                      ...scripts.map((s) => ({ key: `script-${s.id}`, label: s.name })),
                    ],
                  },
                ],
                onClick: ({ key }) => {
                  if (key === 'clear') void store.clearHistory(active.id)
                  else if (key === 'traffic') setTrafficOpen(true)
                  else if (key.startsWith('expmsg-')) {
                    const fmt = key.slice(7) as ExchangeFormat
                    void (async () => {
                      try {
                        const all = await listAllMessages(active.id)
                        if (await exportMessages(active.name, all, fmt)) toast.success('OK')
                      } catch (e) {
                        toast.error(String(e))
                      }
                    })()
                  } else if (key === 'script-none') store.setActiveScript(null)
                  else if (key.startsWith('script-')) store.setActiveScript(key.slice(7))
                },
              }}
            >
              <Button size="small" type="text" icon={<MoreOutlined />} />
            </Dropdown>
          </div>

          <div className="flow-messages" ref={flowRef}>
            {msgs.length >= 200 && (
              <Button size="small" type="link" onClick={() => store.loadMoreMessages(active.id)}>
                ↑ more
              </Button>
            )}
            {filteredMsgs.length === 0 && (
              <div className="empty-center">
                <Empty description={t('noMessages')} />
              </div>
            )}
            {filteredMsgs.map((m) => (
              <MessageBubble
                key={m.id}
                msg={m}
                viewFormat={viewFormat}
                accentColor={accentFor(m)}
                onCopyTopic={(tp) => void copyText(tp)}
                onDelete={() => void store.removeMessage(active.id, m.id)}
              />
            ))}
          </div>

          {/* publish bar */}
          <div className="publish-bar">
            <div className="publish-row">
              <Input
                size="small"
                placeholder={t('topic')}
                value={pubTopic}
                onChange={(e) => setPubTopic(e.target.value)}
                style={{ flex: 1 }}
              />
              <Select
                size="small"
                value={pubFormat}
                onChange={setPubFormat}
                style={{ width: 100 }}
                options={FORMATS.map((f) => ({ value: f, label: f }))}
              />
              <Select
                size="small"
                value={pubQos}
                onChange={setPubQos}
                style={{ width: 84 }}
                options={[0, 1, 2].map((q) => ({ value: q, label: `QoS ${q}` }))}
              />
              <Checkbox checked={pubRetain} onChange={(e) => setPubRetain(e.target.checked)}>
                {t('retain')}
              </Checkbox>
              {active.mqttVersion === '5.0' && (
                <Popover
                  trigger="click"
                  title={t('properties')}
                  content={
                    <Space direction="vertical" size={4} style={{ width: 260 }}>
                      <Input
                        size="small"
                        placeholder="Content Type"
                        value={propContentType}
                        onChange={(e) => setPropContentType(e.target.value)}
                      />
                      <Input
                        size="small"
                        placeholder="Response Topic"
                        value={propResponseTopic}
                        onChange={(e) => setPropResponseTopic(e.target.value)}
                      />
                      <Input
                        size="small"
                        placeholder="Correlation Data"
                        value={propCorrelation}
                        onChange={(e) => setPropCorrelation(e.target.value)}
                      />
                      <Space.Compact block>
                        <InputNumber
                          size="small"
                          placeholder="Message Expiry (s)"
                          style={{ flex: 1 }}
                          value={propExpiry}
                          onChange={(v) => setPropExpiry(v)}
                        />
                        <InputNumber
                          size="small"
                          placeholder="Topic Alias"
                          style={{ flex: 1 }}
                          value={propTopicAlias}
                          onChange={(v) => setPropTopicAlias(v)}
                        />
                      </Space.Compact>
                      <Checkbox checked={propPfi} onChange={(e) => setPropPfi(e.target.checked)}>
                        Payload Format Indicator
                      </Checkbox>
                      <Input.TextArea
                        rows={3}
                        placeholder={`${t('userProperties')} (key: value \u6bcf\u884c\u4e00\u6761)`}
                        value={propUserProps}
                        onChange={(e) => setPropUserProps(e.target.value)}
                      />
                    </Space>
                  }
                >
                  <Button size="small" type="text" icon={<ControlOutlined />} />
                </Popover>
              )}
              <Tooltip title={t('timedMessage')}>
                <Button
                  size="small"
                  type={timedRunning ? 'primary' : 'text'}
                  icon={timedRunning ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                  onClick={() => {
                    if (timedRunning) store.stopTimedPublish(active.id)
                    else setTimedOpen(true)
                  }}
                />
              </Tooltip>
              <Button size="small" type="primary" icon={<SendOutlined />} onClick={doPublish}>
                {t('publish')}
              </Button>
            </div>
            <CodeMirror
              value={pubPayload}
              height="90px"
              extensions={[
                Prec.highest(
                  keymap.of([
                    {
                      key: 'Mod-Enter',
                      run: () => {
                        void doPublish()
                        return true
                      },
                    },
                  ]),
                ),
                ...(pubFormat === 'json' ? [cmJson()] : []),
              ]}
              theme={document.body.dataset.theme === 'dark' ? 'dark' : 'light'}
              onChange={setPubPayload}
              basicSetup={{ lineNumbers: false, foldGutter: false }}
            />
          </div>
        </div>
      ) : (
        <div className="empty-center" style={{ flex: 1 }}>
          <Empty description={t('emptyConnectionTip')} />
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            {t('newConnection')}
          </Button>
        </div>
      )}

      <ConnectionForm open={formOpen} editing={editing} onClose={() => setFormOpen(false)} />
      {active && (
        <TrafficModal
          open={trafficOpen}
          connectionId={active.id}
          onClose={() => setTrafficOpen(false)}
        />
      )}

      <Modal
        title={t('timedMessage')}
        open={timedOpen}
        onCancel={() => setTimedOpen(false)}
        onOk={() => {
          if (active) {
            store.startTimedPublish(
              active.id,
              timedInterval,
              pubTopic,
              pubPayload,
              pubFormat,
              pubQos,
              pubRetain,
            )
          }
          setTimedOpen(false)
        }}
      >
        <Space>
          {t('intervalSec')}
          <InputNumber min={1} value={timedInterval} onChange={(v) => setTimedInterval(v ?? 5)} />
        </Space>
      </Modal>

      <Modal
        title={isNewSub ? t('addSubscription') : t('editSubscription')}
        open={!!editSub}
        onCancel={() => setEditSub(null)}
        onOk={submitSubModal}
        okText={t('save')}
        cancelText={t('cancel')}
      >
        {editSub && (
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            {/* Topic */}
            <div>
              <div style={{ marginBottom: 4 }}><b>* Topic</b></div>
              <Input.TextArea
                autoSize={{ minRows: 2, maxRows: 5 }}
                placeholder={isNewSub ? 'testtopic/#' : undefined}
                value={editSub.topic}
                onChange={(e) => setEditSub({ ...editSub, topic: e.target.value })}
              />
            </div>
            {/* QoS + Color */}
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <div style={{ marginBottom: 4 }}><b>* QoS</b></div>
                <Space.Compact block>
                  <InputNumber
                    min={0}
                    max={2}
                    value={editSub.qos}
                    onChange={(v) => setEditSub({ ...editSub, qos: (v ?? 0) as QoS })}
                    style={{ width: 60 }}
                  />
                  <Select
                    value={editSub.qos}
                    onChange={(v) => setEditSub({ ...editSub, qos: v as QoS })}
                    style={{ flex: 1 }}
                    options={[
                      { value: 0, label: t('qosAtMostOnce') },
                      { value: 1, label: t('qosAtLeastOnce') },
                      { value: 2, label: t('qosExactlyOnce') },
                    ]}
                  />
                </Space.Compact>
              </div>
              <div>
                <div style={{ marginBottom: 4 }}><b>{t('color')}</b></div>
                <Space>
                  <ColorPicker
                    value={editSub.color}
                    onChange={(c) => setEditSub({ ...editSub, color: c.toHexString() })}
                  />
                  <Input
                    value={editSub.color}
                    style={{ width: 90 }}
                    onChange={(e) => setEditSub({ ...editSub, color: e.target.value })}
                  />
                </Space>
              </div>
            </div>
            {/* Alias */}
            <div>
              <div style={{ marginBottom: 4 }}>{t('alias')}</div>
              <Input.TextArea
                autoSize={{ minRows: 2, maxRows: 4 }}
                placeholder={isNewSub ? t('alias') : undefined}
                value={editSub.alias}
                onChange={(e) => setEditSub({ ...editSub, alias: e.target.value })}
              />
            </div>
            {/* Subscription Identifier */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span>{t('subscriptionIdentifier')}</span>
              <InputNumber
                min={1}
                value={editSub.subscriptionIdentifier}
                onChange={(v) => setEditSub({ ...editSub, subscriptionIdentifier: v })}
                style={{ flex: 1 }}
              />
            </div>
            {/* No Local */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span>{t('noLocal')}</span>
              <Radio.Group
                value={editSub.noLocal}
                onChange={(e) => setEditSub({ ...editSub, noLocal: e.target.value })}
              >
                <Radio value={true}>true</Radio>
                <Radio value={false}>false</Radio>
              </Radio.Group>
            </div>
            {/* Retain as Published */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span>{t('retainAsPublished')}</span>
              <Radio.Group
                value={editSub.retainAsPublished}
                onChange={(e) => setEditSub({ ...editSub, retainAsPublished: e.target.value })}
              >
                <Radio value={true}>true</Radio>
                <Radio value={false}>false</Radio>
              </Radio.Group>
            </div>
            {/* Retain Handling */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <span>{t('retainHandling')}</span>
              <Select
                value={editSub.retainHandling}
                onChange={(v) => setEditSub({ ...editSub, retainHandling: v as 0 | 1 | 2 })}
                style={{ flex: 1 }}
                options={[
                  { value: 0, label: '0' },
                  { value: 1, label: '1' },
                  { value: 2, label: '2' },
                ]}
              />
            </div>
          </Space>
        )}
      </Modal>
    </div>
  )

  function ConnItem({ c }: { c: Connection }) {
    const st = connStates[c.id] ?? 'disconnected'
    return (
      <div
        className={`conn-item ${activeConnectionId === c.id ? 'active' : ''}`}
        onClick={() => store.setActiveConnection(c.id)}
      >
        <div className="conn-name">
          <span className={`status-dot ${st}`} />
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span>
          <Dropdown menu={connMenu(c)} trigger={['click']}>
            <Button
              size="small"
              type="text"
              icon={<MoreOutlined />}
              onClick={(e) => e.stopPropagation()}
            />
          </Dropdown>
        </div>
        <div className="conn-host">
          {c.protocol}://{c.host}:{c.port}
        </div>
      </div>
    )
  }
}


