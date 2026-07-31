// Shared domain types, aligned with the SQLite schema in services/db.ts
export type Protocol = 'mqtt' | 'mqtts' | 'ws' | 'wss'
export type MqttVersion = '3.1.1' | '5.0'
export type PayloadFormat = 'plaintext' | 'json' | 'base64' | 'hex' | 'cbor' | 'msgpack'
export type QoS = 0 | 1 | 2

export interface SslConfig {
  enabled: boolean
  verifyServer: boolean
  caPath?: string
  certPath?: string
  keyPath?: string
  alpn?: string[]
}

export interface WillConfig {
  topic: string
  payload: string
  qos: QoS
  retain: boolean
}

export interface Mqtt5Props {
  sessionExpiryInterval?: number
  receiveMaximum?: number
  maximumPacketSize?: number
  topicAliasMaximum?: number
  requestResponseInformation?: boolean
  requestProblemInformation?: boolean
  userProperties?: [string, string][]
}

export interface Collection {
  id: string
  name: string
  parentId: string | null
  orderNo: number
}

export interface Connection {
  id: string
  collectionId: string | null
  name: string
  clientId: string
  protocol: Protocol
  host: string
  port: number
  path: string
  mqttVersion: MqttVersion
  username: string
  password: string
  keepalive: number
  cleanStart: boolean
  connectTimeout: number
  autoReconnect: boolean
  reconnectPeriod: number
  ssl: SslConfig
  will: WillConfig | null
  properties: Mqtt5Props | null
  createdAt: number
  orderNo: number
}

export interface Subscription {
  id: string
  connectionId: string
  topic: string
  qos: QoS
  alias: string
  color: string
  noLocal: boolean
  retainAsPublished: boolean
  retainHandling: 0 | 1 | 2
  subscriptionIdentifier: number | null
  enabled: boolean
}

export type MessageType = 'received' | 'published'

export interface PublishMqtt5Props {
  payloadFormatIndicator?: boolean
  messageExpiryInterval?: number
  topicAlias?: number
  responseTopic?: string
  correlationData?: string
  contentType?: string
  userProperties?: [string, string][]
}

export interface Message {
  id: string
  connectionId: string
  type: MessageType
  topic: string
  /** base64-encoded raw bytes */
  payload: string
  payloadFormat: PayloadFormat
  qos: QoS
  retain: boolean
  dup: boolean
  properties: Record<string, unknown> | null
  createdAt: number
}

export interface Script {
  id: string
  name: string
  content: string
  createdAt: number
}

export type SchemaType = 'protobuf' | 'avro'

export interface SchemaItem {
  id: string
  name: string
  type: SchemaType
  content: string
  createdAt: number
}

export interface LogEntry {
  time: number
  level: 'info' | 'warn' | 'error'
  message: string
}

export interface TimedMessageTask {
  connectionId: string
  intervalSec: number
  timer: number
}

export type ConnState = 'disconnected' | 'connecting' | 'connected'

export interface AppSettings {
  theme: 'light' | 'dark' | 'auto'
  language: 'zh' | 'en'
  autoResub: boolean
  autoScroll: boolean
  maxReconnectTimes: number
  syncOsTheme: boolean
  aiBaseUrl: string
  aiApiKey: string
  aiModel: string
}

export const defaultSettings: AppSettings = {
  theme: 'light',
  language: 'zh',
  autoResub: true,
  autoScroll: true,
  maxReconnectTimes: 10,
  syncOsTheme: false,
  aiBaseUrl: 'https://api.openai.com/v1',
  aiApiKey: '',
  aiModel: 'gpt-4o-mini',
}

export function defaultConnection(): Omit<Connection, 'id' | 'createdAt'> {
  return {
    collectionId: null,
    name: '',
    clientId: `mqttx_${Math.random().toString(16).slice(2, 10)}`,
    protocol: 'mqtt',
    host: 'broker.emqx.io',
    port: 1883,
    path: '/mqtt',
    mqttVersion: '5.0',
    username: '',
    password: '',
    keepalive: 60,
    cleanStart: true,
    connectTimeout: 10,
    autoReconnect: true,
    reconnectPeriod: 4,
    ssl: { enabled: false, verifyServer: true },
    will: null,
    properties: null,
    orderNo: 0,
  }
}
