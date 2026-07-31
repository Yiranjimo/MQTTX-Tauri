// SQLite persistence via tauri-plugin-sql, with an in-memory fallback so the
// UI can run in a plain browser (dev smoke testing without Tauri).
import type {
  Collection,
  Connection,
  Message,
  SchemaItem,
  Script,
  Subscription,
} from '../types'

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

type Row = Record<string, unknown>

interface DbLike {
  execute(sql: string, params?: unknown[]): Promise<unknown>
  select<T = Row[]>(sql: string, params?: unknown[]): Promise<T>
}

let db: DbLike | null = null

// ---------- in-memory fallback (browser smoke mode) ----------
class MemoryStore {
  collections: Collection[] = []
  connections: Connection[] = []
  subscriptions: Subscription[] = []
  messages: Message[] = []
  scripts: Script[] = []
  schemas: SchemaItem[] = []
}
export const mem = new MemoryStore()

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT, order_no INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY, collection_id TEXT, name TEXT NOT NULL, client_id TEXT,
    protocol TEXT, host TEXT, port INTEGER, path TEXT, mqtt_version TEXT,
    username TEXT, password TEXT, keepalive INTEGER, clean_start INTEGER,
    connect_timeout INTEGER, auto_reconnect INTEGER, reconnect_period INTEGER,
    ssl TEXT, will TEXT, properties TEXT, created_at INTEGER, order_no INTEGER DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, topic TEXT NOT NULL,
    qos INTEGER, alias TEXT, color TEXT, no_local INTEGER, retain_as_published INTEGER,
    retain_handling INTEGER, subscription_identifier INTEGER, enabled INTEGER DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, type TEXT, topic TEXT,
    payload TEXT, payload_format TEXT, qos INTEGER, retain INTEGER, dup INTEGER,
    properties TEXT, created_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_conn ON messages(connection_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS scripts (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, content TEXT, created_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS schemas (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT, content TEXT, created_at INTEGER
  )`,
]

export async function initDb(): Promise<void> {
  if (!isTauri) return
  const Database = (await import('@tauri-apps/plugin-sql')).default
  db = (await Database.load('sqlite:mqttx.db')) as unknown as DbLike
  for (const sql of MIGRATIONS) await db.execute(sql)
}

// ---------- row mapping ----------
function rowToConnection(r: Row): Connection {
  return {
    id: r.id as string,
    collectionId: (r.collection_id as string) || null,
    name: r.name as string,
    clientId: r.client_id as string,
    protocol: r.protocol as Connection['protocol'],
    host: r.host as string,
    port: r.port as number,
    path: (r.path as string) ?? '/mqtt',
    mqttVersion: r.mqtt_version as Connection['mqttVersion'],
    username: (r.username as string) ?? '',
    password: (r.password as string) ?? '',
    keepalive: r.keepalive as number,
    cleanStart: !!r.clean_start,
    connectTimeout: r.connect_timeout as number,
    autoReconnect: !!r.auto_reconnect,
    reconnectPeriod: r.reconnect_period as number,
    ssl: JSON.parse((r.ssl as string) || '{"enabled":false,"verifyServer":true}'),
    will: r.will ? JSON.parse(r.will as string) : null,
    properties: r.properties ? JSON.parse(r.properties as string) : null,
    createdAt: r.created_at as number,
    orderNo: (r.order_no as number) ?? 0,
  }
}

function rowToSubscription(r: Row): Subscription {
  return {
    id: r.id as string,
    connectionId: r.connection_id as string,
    topic: r.topic as string,
    qos: r.qos as Subscription['qos'],
    alias: (r.alias as string) ?? '',
    color: (r.color as string) ?? '#34c388',
    noLocal: !!r.no_local,
    retainAsPublished: !!r.retain_as_published,
    retainHandling: (r.retain_handling as Subscription['retainHandling']) ?? 0,
    subscriptionIdentifier: (r.subscription_identifier as number) ?? null,
    enabled: !!r.enabled,
  }
}

function rowToMessage(r: Row): Message {
  return {
    id: r.id as string,
    connectionId: r.connection_id as string,
    type: r.type as Message['type'],
    topic: r.topic as string,
    payload: r.payload as string,
    payloadFormat: r.payload_format as Message['payloadFormat'],
    qos: r.qos as Message['qos'],
    retain: !!r.retain,
    dup: !!r.dup,
    properties: r.properties ? JSON.parse(r.properties as string) : null,
    createdAt: r.created_at as number,
  }
}

// ---------- collections ----------
export async function listCollections(): Promise<Collection[]> {
  if (!db) return [...mem.collections]
  const rows = await db.select<Row[]>('SELECT * FROM collections ORDER BY order_no')
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    parentId: (r.parent_id as string) || null,
    orderNo: (r.order_no as number) ?? 0,
  }))
}

export async function saveCollection(c: Collection): Promise<void> {
  if (!db) {
    const i = mem.collections.findIndex((x) => x.id === c.id)
    if (i >= 0) mem.collections[i] = c
    else mem.collections.push(c)
    return
  }
  await db.execute(
    `INSERT INTO collections (id, name, parent_id, order_no) VALUES ($1,$2,$3,$4)
     ON CONFLICT(id) DO UPDATE SET name=$2, parent_id=$3, order_no=$4`,
    [c.id, c.name, c.parentId, c.orderNo],
  )
}

export async function deleteCollection(id: string): Promise<void> {
  if (!db) {
    mem.collections = mem.collections.filter((x) => x.id !== id)
    mem.connections = mem.connections.map((c) =>
      c.collectionId === id ? { ...c, collectionId: null } : c,
    )
    return
  }
  await db.execute('UPDATE connections SET collection_id=NULL WHERE collection_id=$1', [id])
  await db.execute('DELETE FROM collections WHERE id=$1', [id])
}

// ---------- connections ----------
export async function listConnections(): Promise<Connection[]> {
  if (!db) return [...mem.connections]
  const rows = await db.select<Row[]>('SELECT * FROM connections ORDER BY order_no, created_at')
  return rows.map(rowToConnection)
}

export async function saveConnection(c: Connection): Promise<void> {
  if (!db) {
    const i = mem.connections.findIndex((x) => x.id === c.id)
    if (i >= 0) mem.connections[i] = c
    else mem.connections.push(c)
    return
  }
  await db.execute(
    `INSERT INTO connections (id, collection_id, name, client_id, protocol, host, port, path,
      mqtt_version, username, password, keepalive, clean_start, connect_timeout,
      auto_reconnect, reconnect_period, ssl, will, properties, created_at, order_no)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
     ON CONFLICT(id) DO UPDATE SET collection_id=$2, name=$3, client_id=$4, protocol=$5,
      host=$6, port=$7, path=$8, mqtt_version=$9, username=$10, password=$11, keepalive=$12,
      clean_start=$13, connect_timeout=$14, auto_reconnect=$15, reconnect_period=$16,
      ssl=$17, will=$18, properties=$19, order_no=$21`,
    [
      c.id, c.collectionId, c.name, c.clientId, c.protocol, c.host, c.port, c.path,
      c.mqttVersion, c.username, c.password, c.keepalive, c.cleanStart ? 1 : 0,
      c.connectTimeout, c.autoReconnect ? 1 : 0, c.reconnectPeriod,
      JSON.stringify(c.ssl), c.will ? JSON.stringify(c.will) : null,
      c.properties ? JSON.stringify(c.properties) : null, c.createdAt, c.orderNo,
    ],
  )
}

export async function deleteConnection(id: string): Promise<void> {
  if (!db) {
    mem.connections = mem.connections.filter((x) => x.id !== id)
    mem.subscriptions = mem.subscriptions.filter((x) => x.connectionId !== id)
    mem.messages = mem.messages.filter((x) => x.connectionId !== id)
    return
  }
  await db.execute('DELETE FROM subscriptions WHERE connection_id=$1', [id])
  await db.execute('DELETE FROM messages WHERE connection_id=$1', [id])
  await db.execute('DELETE FROM connections WHERE id=$1', [id])
}

// ---------- subscriptions ----------
export async function listSubscriptions(connectionId: string): Promise<Subscription[]> {
  if (!db) return mem.subscriptions.filter((s) => s.connectionId === connectionId)
  const rows = await db.select<Row[]>(
    'SELECT * FROM subscriptions WHERE connection_id=$1',
    [connectionId],
  )
  return rows.map(rowToSubscription)
}

export async function saveSubscription(s: Subscription): Promise<void> {
  if (!db) {
    const i = mem.subscriptions.findIndex((x) => x.id === s.id)
    if (i >= 0) mem.subscriptions[i] = s
    else mem.subscriptions.push(s)
    return
  }
  await db.execute(
    `INSERT INTO subscriptions (id, connection_id, topic, qos, alias, color, no_local,
      retain_as_published, retain_handling, subscription_identifier, enabled)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT(id) DO UPDATE SET topic=$3, qos=$4, alias=$5, color=$6, no_local=$7,
      retain_as_published=$8, retain_handling=$9, subscription_identifier=$10, enabled=$11`,
    [
      s.id, s.connectionId, s.topic, s.qos, s.alias, s.color, s.noLocal ? 1 : 0,
      s.retainAsPublished ? 1 : 0, s.retainHandling, s.subscriptionIdentifier,
      s.enabled ? 1 : 0,
    ],
  )
}

export async function deleteSubscription(id: string): Promise<void> {
  if (!db) {
    mem.subscriptions = mem.subscriptions.filter((x) => x.id !== id)
    return
  }
  await db.execute('DELETE FROM subscriptions WHERE id=$1', [id])
}

// ---------- messages ----------
export async function listMessages(
  connectionId: string,
  limit = 200,
  beforeTs?: number,
): Promise<Message[]> {
  if (!db) {
    let list = mem.messages.filter((m) => m.connectionId === connectionId)
    if (beforeTs) list = list.filter((m) => m.createdAt < beforeTs)
    return list.sort((a, b) => a.createdAt - b.createdAt).slice(-limit)
  }
  const rows = await db.select<Row[]>(
    `SELECT * FROM messages WHERE connection_id=$1 ${beforeTs ? 'AND created_at<$3' : ''}
     ORDER BY created_at DESC LIMIT $2`,
    beforeTs ? [connectionId, limit, beforeTs] : [connectionId, limit],
  )
  return rows.map(rowToMessage).reverse()
}

/** All messages of a connection, ascending by time (for export). */
export async function listAllMessages(connectionId: string): Promise<Message[]> {
  if (!db) {
    return mem.messages
      .filter((m) => m.connectionId === connectionId)
      .sort((a, b) => a.createdAt - b.createdAt)
  }
  const rows = await db.select<Row[]>(
    'SELECT * FROM messages WHERE connection_id=$1 ORDER BY created_at',
    [connectionId],
  )
  return rows.map(rowToMessage)
}

export async function saveMessage(m: Message): Promise<void> {
  if (!db) {
    mem.messages.push(m)
    return
  }
  await db.execute(
    `INSERT INTO messages (id, connection_id, type, topic, payload, payload_format,
      qos, retain, dup, properties, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      m.id, m.connectionId, m.type, m.topic, m.payload, m.payloadFormat, m.qos,
      m.retain ? 1 : 0, m.dup ? 1 : 0,
      m.properties ? JSON.stringify(m.properties) : null, m.createdAt,
    ],
  )
}

export async function clearMessages(connectionId: string): Promise<void> {
  if (!db) {
    mem.messages = mem.messages.filter((m) => m.connectionId !== connectionId)
    return
  }
  await db.execute('DELETE FROM messages WHERE connection_id=$1', [connectionId])
}

export async function deleteMessage(id: string): Promise<void> {
  if (!db) {
    mem.messages = mem.messages.filter((m) => m.id !== id)
    return
  }
  await db.execute('DELETE FROM messages WHERE id=$1', [id])
}

// ---------- scripts ----------
export async function listScripts(): Promise<Script[]> {
  if (!db) return [...mem.scripts]
  const rows = await db.select<Row[]>('SELECT * FROM scripts ORDER BY created_at')
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    content: r.content as string,
    createdAt: r.created_at as number,
  }))
}

export async function saveScript(s: Script): Promise<void> {
  if (!db) {
    const i = mem.scripts.findIndex((x) => x.id === s.id)
    if (i >= 0) mem.scripts[i] = s
    else mem.scripts.push(s)
    return
  }
  await db.execute(
    `INSERT INTO scripts (id, name, content, created_at) VALUES ($1,$2,$3,$4)
     ON CONFLICT(id) DO UPDATE SET name=$2, content=$3`,
    [s.id, s.name, s.content, s.createdAt],
  )
}

export async function deleteScript(id: string): Promise<void> {
  if (!db) {
    mem.scripts = mem.scripts.filter((x) => x.id !== id)
    return
  }
  await db.execute('DELETE FROM scripts WHERE id=$1', [id])
}

// ---------- schemas ----------
export async function listSchemas(): Promise<SchemaItem[]> {
  if (!db) return [...mem.schemas]
  const rows = await db.select<Row[]>('SELECT * FROM schemas ORDER BY created_at')
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    type: r.type as SchemaItem['type'],
    content: r.content as string,
    createdAt: r.created_at as number,
  }))
}

export async function saveSchema(s: SchemaItem): Promise<void> {
  if (!db) {
    const i = mem.schemas.findIndex((x) => x.id === s.id)
    if (i >= 0) mem.schemas[i] = s
    else mem.schemas.push(s)
    return
  }
  await db.execute(
    `INSERT INTO schemas (id, name, type, content, created_at) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT(id) DO UPDATE SET name=$2, type=$3, content=$4`,
    [s.id, s.name, s.type, s.content, s.createdAt],
  )
}

export async function deleteSchema(id: string): Promise<void> {
  if (!db) {
    mem.schemas = mem.schemas.filter((x) => x.id !== id)
    return
  }
  await db.execute('DELETE FROM schemas WHERE id=$1', [id])
}
