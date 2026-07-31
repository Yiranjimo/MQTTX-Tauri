// Script execution (user JS payload transformers), Protobuf/Avro schema
// codecs, and the OpenAI-compatible Copilot client.
import protobuf from 'protobufjs'
import avro from 'avsc'
import { Buffer } from 'buffer'
import type { SchemaItem } from '../types'

// ---------- scripts ----------
export const DEFAULT_SCRIPT = `/**
 * @param {string} value - Payload
 * @param {string} msgType - Message type, value is 'received' or 'publish'
 * @return {string} - Processed payload
 */
function handlePayload(value, msgType) {
  return value.toUpperCase()
}

execute(handlePayload)
`

/** Run a MQTTX-style script: it must call execute(fn) with a transformer. */
export function runScript(script: string, payload: string, msgType: 'received' | 'publish'): string {
  let result: unknown = payload
  const execute = (fn: (value: string, type: string) => unknown) => {
    result = fn(payload, msgType)
  }
  const runner = new Function('execute', 'value', 'msgType', script)
  runner(execute, payload, msgType)
  if (typeof result === 'object') return JSON.stringify(result)
  return String(result)
}

// ---------- schema codecs ----------
export function protoEncode(schema: string, typeName: string, json: string): Uint8Array {
  const root = protobuf.parse(schema).root
  const type = root.lookupType(typeName)
  const obj = JSON.parse(json)
  const err = type.verify(obj)
  if (err) throw new Error(err)
  return type.encode(type.create(obj)).finish()
}

export function protoDecode(schema: string, typeName: string, bytes: Uint8Array): string {
  const root = protobuf.parse(schema).root
  const type = root.lookupType(typeName)
  const msg = type.decode(bytes)
  return JSON.stringify(type.toObject(msg, { longs: String, enums: String }), null, 2)
}

export function avroEncode(schema: string, json: string): Uint8Array {
  const type = avro.Type.forSchema(JSON.parse(schema))
  return new Uint8Array(type.toBuffer(JSON.parse(json)))
}

export function avroDecode(schema: string, bytes: Uint8Array): string {
  const type = avro.Type.forSchema(JSON.parse(schema))
  return JSON.stringify(type.fromBuffer(Buffer.from(bytes)), null, 2)
}

export function applySchemaEncode(item: SchemaItem, typeName: string, json: string): Uint8Array {
  return item.type === 'protobuf' ? protoEncode(item.content, typeName, json) : avroEncode(item.content, json)
}

export function applySchemaDecode(item: SchemaItem, typeName: string, bytes: Uint8Array): string {
  return item.type === 'protobuf' ? protoDecode(item.content, typeName, bytes) : avroDecode(item.content, bytes)
}

// ---------- Copilot (OpenAI-compatible) ----------
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

const COPILOT_SYSTEM = `You are MQTTX Copilot, an MQTT expert assistant embedded in an MQTT client.
Help users with MQTT concepts, connection issues, topic design, payload generation and EMQX.
When asked to generate test data, output valid JSON payloads. Answer in the user's language.`

export async function chatCompletion(
  baseUrl: string,
  apiKey: string,
  model: string,
  history: ChatMessage[],
  onDelta: (text: string) => void,
): Promise<void> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      stream: true,
      messages: [{ role: 'system', content: COPILOT_SYSTEM }, ...history],
    }),
  })
  if (!res.ok || !res.body) {
    throw new Error(`API error ${res.status}: ${await res.text()}`)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const line of lines) {
      const data = line.replace(/^data: /, '').trim()
      if (!data || data === '[DONE]') continue
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content
        if (delta) onDelta(delta)
      } catch {
        // ignore malformed keep-alive lines
      }
    }
  }
}
