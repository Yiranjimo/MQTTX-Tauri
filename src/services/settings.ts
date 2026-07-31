// App settings via tauri-plugin-store (localStorage fallback in browser),
// plus a lightweight in-app log collector for the Log page.
import { defaultSettings, type AppSettings, type LogEntry } from '../types'
import { isTauri } from './db'

const KEY = 'mqttx-settings'

export async function loadSettings(): Promise<AppSettings> {
  if (!isTauri) {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : { ...defaultSettings }
  }
  const { load } = await import('@tauri-apps/plugin-store')
  const store = await load('settings.json', { autoSave: true })
  const saved = (await store.get<AppSettings>(KEY)) ?? {}
  return { ...defaultSettings, ...saved }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  if (!isTauri) {
    localStorage.setItem(KEY, JSON.stringify(settings))
    return
  }
  const { load } = await import('@tauri-apps/plugin-store')
  const store = await load('settings.json', { autoSave: true })
  await store.set(KEY, settings)
  await store.save()
}

// ---------- in-app logs ----------
const logs: LogEntry[] = []
const logListeners = new Set<() => void>()

export function appLog(level: LogEntry['level'], message: string): void {
  logs.push({ time: Date.now(), level, message })
  if (logs.length > 5000) logs.splice(0, logs.length - 5000)
  logListeners.forEach((fn) => fn())
}

export function getLogs(): LogEntry[] {
  return logs
}

export function clearLogs(): void {
  logs.length = 0
  logListeners.forEach((fn) => fn())
}

export function onLogsChange(fn: () => void): () => void {
  logListeners.add(fn)
  return () => logListeners.delete(fn)
}
