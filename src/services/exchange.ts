// Connection data import/export in JSON / CSV / XML / Excel, matching the
// exchange formats of the original MQTTX, plus message-history export.
import * as XLSX from 'xlsx'
import { XMLBuilder, XMLParser } from 'fast-xml-parser'
import type { Connection, Message, Subscription } from '../types'
import { base64ToBytes } from './codec'
import { isTauri } from './db'

export interface ExchangeData {
  connections: Connection[]
  subscriptions: Subscription[]
}

export type ExchangeFormat = 'json' | 'csv' | 'xml' | 'xlsx'

interface FlatRow extends Record<string, unknown> {
  id: string
}

function flatten(data: ExchangeData): FlatRow[] {
  return data.connections.map((c) => ({
    ...c,
    ssl: JSON.stringify(c.ssl),
    will: c.will ? JSON.stringify(c.will) : '',
    properties: c.properties ? JSON.stringify(c.properties) : '',
    subscriptions: JSON.stringify(
      data.subscriptions.filter((s) => s.connectionId === c.id),
    ),
  }))
}

function unflatten(rows: FlatRow[]): ExchangeData {
  const connections: Connection[] = []
  const subscriptions: Subscription[] = []
  for (const r of rows) {
    const subs = r.subscriptions ? JSON.parse(String(r.subscriptions)) : []
    subscriptions.push(...subs)
    const { subscriptions: _drop, ...rest } = r
    connections.push({
      ...(rest as unknown as Connection),
      port: Number(r.port),
      keepalive: Number(r.keepalive),
      connectTimeout: Number(r.connectTimeout),
      reconnectPeriod: Number(r.reconnectPeriod),
      orderNo: Number(r.orderNo ?? 0),
      createdAt: Number(r.createdAt ?? Date.now()),
      cleanStart: String(r.cleanStart) === 'true' || r.cleanStart === 1 || r.cleanStart === true,
      autoReconnect:
        String(r.autoReconnect) === 'true' || r.autoReconnect === 1 || r.autoReconnect === true,
      ssl: r.ssl ? JSON.parse(String(r.ssl)) : { enabled: false, verifyServer: true },
      will: r.will ? JSON.parse(String(r.will)) : null,
      properties: r.properties ? JSON.parse(String(r.properties)) : null,
    })
  }
  return { connections, subscriptions }
}

export function serialize(data: ExchangeData, format: ExchangeFormat): Uint8Array {
  switch (format) {
    case 'json':
      return new TextEncoder().encode(JSON.stringify(data, null, 2))
    case 'csv': {
      const ws = XLSX.utils.json_to_sheet(flatten(data))
      return new TextEncoder().encode(XLSX.utils.sheet_to_csv(ws))
    }
    case 'xml': {
      const builder = new XMLBuilder({ format: true, arrayNodeName: 'connection' })
      const xml = builder.build({ root: { connection: flatten(data) } })
      return new TextEncoder().encode(String(xml))
    }
    case 'xlsx': {
      const ws = XLSX.utils.json_to_sheet(flatten(data))
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'connections')
      return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
    }
  }
}

export function deserialize(bytes: Uint8Array, format: ExchangeFormat): ExchangeData {
  switch (format) {
    case 'json': {
      const obj = JSON.parse(new TextDecoder().decode(bytes))
      if (Array.isArray(obj)) return unflatten(obj)
      return obj as ExchangeData
    }
    case 'csv': {
      const wb = XLSX.read(new TextDecoder().decode(bytes), { type: 'string' })
      const rows = XLSX.utils.sheet_to_json<FlatRow>(wb.Sheets[wb.SheetNames[0]])
      return unflatten(rows)
    }
    case 'xml': {
      const parser = new XMLParser()
      const obj = parser.parse(new TextDecoder().decode(bytes))
      let rows = obj?.root?.connection ?? []
      if (!Array.isArray(rows)) rows = [rows]
      return unflatten(rows as FlatRow[])
    }
    case 'xlsx': {
      const wb = XLSX.read(bytes, { type: 'array' })
      const rows = XLSX.utils.sheet_to_json<FlatRow>(wb.Sheets[wb.SheetNames[0]])
      return unflatten(rows)
    }
  }
}

async function saveBytes(filename: string, bytes: Uint8Array, format: ExchangeFormat): Promise<boolean> {
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const path = await save({
      defaultPath: filename,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    if (!path) return false
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    await writeFile(path, bytes)
    return true
  }
  const blob = new Blob([bytes.buffer as ArrayBuffer])
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
  return true
}

export async function exportToFile(data: ExchangeData, format: ExchangeFormat): Promise<boolean> {
  return saveBytes(`mqttx-export.${format}`, serialize(data, format), format)
}

// ---------- message history export (export-only, no import) ----------

interface MessageRow extends Record<string, unknown> {
  time: string
  type: string
  topic: string
  qos: number
  retain: boolean
  payload: string
  properties: string
}

function messageToRow(m: Message): MessageRow {
  // Decode as plaintext; fall back to the raw base64 for binary payloads.
  let payload: string
  try {
    payload = new TextDecoder().decode(base64ToBytes(m.payload))
    if (payload.includes('\uFFFD')) payload = `base64:${m.payload}`
  } catch {
    payload = `base64:${m.payload}`
  }
  return {
    time: new Date(m.createdAt).toLocaleString(),
    type: m.type,
    topic: m.topic,
    qos: m.qos,
    retain: m.retain,
    payload,
    properties: m.properties ? JSON.stringify(m.properties) : '',
  }
}

export function serializeMessages(messages: Message[], format: ExchangeFormat): Uint8Array {
  const rows = messages.map(messageToRow)
  switch (format) {
    case 'json':
      return new TextEncoder().encode(JSON.stringify(rows, null, 2))
    case 'csv': {
      const ws = XLSX.utils.json_to_sheet(rows)
      return new TextEncoder().encode(XLSX.utils.sheet_to_csv(ws))
    }
    case 'xml': {
      const builder = new XMLBuilder({ format: true, arrayNodeName: 'message' })
      const xml = builder.build({ root: { message: rows } })
      return new TextEncoder().encode(String(xml))
    }
    case 'xlsx': {
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'messages')
      return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
    }
  }
}

export async function exportMessages(
  connName: string,
  messages: Message[],
  format: ExchangeFormat,
): Promise<boolean> {
  const safeName = connName.replace(/[\\/:*?"<>|]/g, '_') || 'connection'
  return saveBytes(
    `mqttx-messages-${safeName}.${format}`,
    serializeMessages(messages, format),
    format,
  )
}

export async function importFromFile(): Promise<ExchangeData | null> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const path = await open({
      multiple: false,
      filters: [{ name: 'Data', extensions: ['json', 'csv', 'xml', 'xlsx'] }],
    })
    if (!path || typeof path !== 'string') return null
    const { readFile } = await import('@tauri-apps/plugin-fs')
    const bytes = await readFile(path)
    const ext = path.split('.').pop()?.toLowerCase() as ExchangeFormat
    return deserialize(bytes, ext)
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,.csv,.xml,.xlsx'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      const bytes = new Uint8Array(await file.arrayBuffer())
      const ext = file.name.split('.').pop()?.toLowerCase() as ExchangeFormat
      resolve(deserialize(bytes, ext))
    }
    input.click()
  })
}
