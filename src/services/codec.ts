// Payload format conversions. All payloads cross the IPC boundary as base64.
import { decode as cborDecode, encode as cborEncode } from 'cbor-x'
import { decode as mpDecode, encode as mpEncode } from '@msgpack/msgpack'
import type { PayloadFormat } from '../types'

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

/** Convert user editor input (in the given format) to raw bytes for publishing. */
export function encodePayload(input: string, format: PayloadFormat): Uint8Array {
  switch (format) {
    case 'plaintext':
      return textEncoder.encode(input)
    case 'json': {
      // Validate but publish the original text so formatting is preserved
      JSON.parse(input)
      return textEncoder.encode(input)
    }
    case 'base64':
      return base64ToBytes(input.trim())
    case 'hex': {
      const clean = input.replace(/[\s,]/g, '')
      if (clean.length % 2 !== 0) throw new Error('Invalid hex length')
      const bytes = new Uint8Array(clean.length / 2)
      for (let i = 0; i < clean.length; i += 2) {
        const v = parseInt(clean.slice(i, i + 2), 16)
        if (Number.isNaN(v)) throw new Error('Invalid hex string')
        bytes[i / 2] = v
      }
      return bytes
    }
    case 'cbor':
      return new Uint8Array(cborEncode(JSON.parse(input)))
    case 'msgpack':
      return mpEncode(JSON.parse(input))
  }
}

/** Render raw bytes for display in the given format. */
export function decodePayload(bytes: Uint8Array, format: PayloadFormat): string {
  switch (format) {
    case 'plaintext':
      return textDecoder.decode(bytes)
    case 'json': {
      const text = textDecoder.decode(bytes)
      try {
        return JSON.stringify(JSON.parse(text), null, 2)
      } catch {
        return text
      }
    }
    case 'base64':
      return bytesToBase64(bytes)
    case 'hex': {
      return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ')
    }
    case 'cbor':
      try {
        return JSON.stringify(cborDecode(bytes), null, 2)
      } catch (e) {
        return `[CBOR decode error] ${String(e)}`
      }
    case 'msgpack':
      try {
        return JSON.stringify(mpDecode(bytes), null, 2)
      } catch (e) {
        return `[MsgPack decode error] ${String(e)}`
      }
  }
}

/** Re-render a base64 payload from one display format to another. */
export function renderBase64Payload(b64: string, format: PayloadFormat): string {
  return decodePayload(base64ToBytes(b64), format)
}
