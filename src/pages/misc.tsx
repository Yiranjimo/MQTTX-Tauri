// Log page + Copilot page + Settings page + About page (compact modules)
import { useEffect, useRef, useState } from 'react'
import {
  App as AntApp,
  Button,
  Card,
  Divider,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Typography,
} from 'antd'
import { ClearOutlined, GithubOutlined, SendOutlined, SyncOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { useApp } from '../stores/app'
import { clearLogs, getLogs, onLogsChange } from '../services/settings'
import { chatCompletion, type ChatMessage } from '../services/script'

export function LogPageImpl() {
  const { t } = useTranslation()
  const [, force] = useState(0)
  useEffect(() => onLogsChange(() => force((n) => n + 1)), [])
  const logs = getLogs()
  return (
    <div className="page-pad">
      <Space style={{ marginBottom: 12 }}>
        <b>{t('log')}</b>
        <Button size="small" icon={<ClearOutlined />} onClick={clearLogs}>
          {t('clearLogs')}
        </Button>
      </Space>
      <div>
        {logs.length === 0 && <div style={{ opacity: 0.5 }}>-</div>}
        {logs.map((l, i) => (
          <div key={i} className={`log-line ${l.level}`}>
            [{new Date(l.time).toLocaleTimeString()}] [{l.level.toUpperCase()}] {l.message}
          </div>
        ))}
      </div>
    </div>
  )
}

export function CopilotPageImpl() {
  const { t } = useTranslation()
  const { message: toast } = AntApp.useApp()
  const settings = useApp((s) => s.settings)
  const [history, setHistory] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  const send = async () => {
    if (!input.trim() || busy) return
    if (!settings.aiApiKey) {
      toast.warning(`${t('aiSettings')}: ${t('apiKey')}?`)
      return
    }
    const next: ChatMessage[] = [...history, { role: 'user', content: input }]
    setHistory([...next, { role: 'assistant', content: '' }])
    setInput('')
    setBusy(true)
    try {
      let acc = ''
      await chatCompletion(settings.aiBaseUrl, settings.aiApiKey, settings.aiModel, next, (d) => {
        acc += d
        setHistory([...next, { role: 'assistant', content: acc }])
        listRef.current?.scrollTo(0, listRef.current.scrollHeight)
      })
    } catch (e) {
      setHistory([...next, { role: 'assistant', content: `Error: ${String(e)}` }])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div className="chat-list" ref={listRef}>
        {history.length === 0 && (
          <div className="empty-center">
            <Typography.Title level={4}>🤖 MQTTX Copilot</Typography.Title>
            <div style={{ opacity: 0.6 }}>{t('askCopilot')}</div>
          </div>
        )}
        {history.map((m, i) => (
          <div key={i} className={`chat-bubble ${m.role}`}>
            {m.content || '…'}
          </div>
        ))}
      </div>
      <div style={{ padding: 12, borderTop: '1px solid rgba(128,128,128,.15)', display: 'flex', gap: 8 }}>
        <Input.TextArea
          autoSize={{ minRows: 1, maxRows: 4 }}
          value={input}
          placeholder={t('askCopilot')}
          onChange={(e) => setInput(e.target.value)}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <Button type="primary" icon={<SendOutlined />} loading={busy} onClick={send}>
          {t('send')}
        </Button>
      </div>
    </div>
  )
}

export function SettingsPageImpl() {
  const { t } = useTranslation()
  const settings = useApp((s) => s.settings)
  const updateSettings = useApp((s) => s.updateSettings)

  return (
    <div className="page-pad" style={{ maxWidth: 640 }}>
      <Typography.Title level={4}>{t('settings')}</Typography.Title>
      <Card size="small" title={t('general')}>
        <Form layout="horizontal" labelCol={{ span: 10 }} wrapperCol={{ span: 14 }} size="small">
          <Form.Item label={t('language')}>
            <Select
              value={settings.language}
              style={{ width: 160 }}
              onChange={(v) => updateSettings({ language: v })}
              options={[
                { value: 'zh', label: '简体中文' },
                { value: 'en', label: 'English' },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('theme')}>
            <Select
              value={settings.theme}
              style={{ width: 160 }}
              onChange={(v) => updateSettings({ theme: v })}
              options={[
                { value: 'light', label: t('light') },
                { value: 'dark', label: t('dark') },
                { value: 'auto', label: t('auto') },
              ]}
            />
          </Form.Item>
          <Form.Item label={t('autoResub')}>
            <Switch
              checked={settings.autoResub}
              onChange={(v) => updateSettings({ autoResub: v })}
            />
          </Form.Item>
          <Form.Item label={t('autoScroll')}>
            <Switch
              checked={settings.autoScroll}
              onChange={(v) => updateSettings({ autoScroll: v })}
            />
          </Form.Item>
          <Form.Item label={t('maxReconnectTimes')}>
            <InputNumber
              min={1}
              value={settings.maxReconnectTimes}
              onChange={(v) => updateSettings({ maxReconnectTimes: v ?? 10 })}
            />
          </Form.Item>
        </Form>
      </Card>
      <Divider />
      <Card size="small" title={t('aiSettings')}>
        <Form layout="horizontal" labelCol={{ span: 10 }} wrapperCol={{ span: 14 }} size="small">
          <Form.Item label={t('apiHost')}>
            <Input
              value={settings.aiBaseUrl}
              onChange={(e) => updateSettings({ aiBaseUrl: e.target.value })}
            />
          </Form.Item>
          <Form.Item label={t('apiKey')}>
            <Input.Password
              value={settings.aiApiKey}
              onChange={(e) => updateSettings({ aiApiKey: e.target.value })}
            />
          </Form.Item>
          <Form.Item label={t('model')}>
            <Input
              value={settings.aiModel}
              onChange={(e) => updateSettings({ aiModel: e.target.value })}
            />
          </Form.Item>
        </Form>
      </Card>
    </div>
  )
}

export function AboutPageImpl() {
  const { t } = useTranslation()
  const { message: toast } = AntApp.useApp()
  const [checking, setChecking] = useState(false)

  const checkUpdate = async () => {
    setChecking(true)
    try {
      const res = await fetch('https://api.github.com/repos/emqx/MQTTX/releases/latest')
      const data = await res.json()
      toast.info(`${t('latestVersion')} (MQTTX upstream): ${data.tag_name ?? '-'}`)
    } catch (e) {
      toast.error(String(e))
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="page-pad">
      <div className="empty-center" style={{ opacity: 1 }}>
        <div className="logo-dot" style={{ width: 64, height: 64, fontSize: 24 }}>
          MX
        </div>
        <Typography.Title level={3}>MQTTX Tauri</Typography.Title>
        <div style={{ opacity: 0.6 }}>{t('version')} 0.1.0</div>
        <div style={{ opacity: 0.6, maxWidth: 420, textAlign: 'center' }}>
          A modern MQTT 5.0 desktop client rebuilt with Tauri 2 + React + TypeScript. Inspired by
          EMQ MQTTX.
        </div>
        <Space>
          <Button icon={<GithubOutlined />} href="https://github.com/emqx/MQTTX" target="_blank">
            GitHub
          </Button>
          <Button icon={<SyncOutlined />} loading={checking} onClick={checkUpdate}>
            {t('checkUpdate')}
          </Button>
        </Space>
      </div>
    </div>
  )
}
