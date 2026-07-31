// Scripts (JS payload transformers) + Schemas (Protobuf / Avro) management
import { useState } from 'react'
import {
  App as AntApp,
  Button,
  Input,
  List,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tabs,
  Tag,
} from 'antd'
import { DeleteOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { v4 as uuid } from 'uuid'
import CodeMirror from '@uiw/react-codemirror'
import { useApp } from '../stores/app'
import { DEFAULT_SCRIPT, applySchemaDecode, applySchemaEncode, runScript } from '../services/script'
import { bytesToBase64 } from '../services/codec'
import type { SchemaType } from '../types'

const DEFAULT_PROTO = `syntax = "proto3";
message SensorData {
  string device_id = 1;
  double temperature = 2;
  bool online = 3;
}`

const DEFAULT_AVRO = `{
  "type": "record",
  "name": "SensorData",
  "fields": [
    { "name": "device_id", "type": "string" },
    { "name": "temperature", "type": "double" }
  ]
}`

export default function ScriptsPage() {
  const { t } = useTranslation()
  const { message: toast } = AntApp.useApp()
  const { scripts, schemas } = useApp()
  const store = useApp()

  // scripts state
  const [selScript, setSelScript] = useState<string | null>(null)
  const [scriptContent, setScriptContent] = useState('')
  const [testInput, setTestInput] = useState('{ "msg": "hello" }')
  const [testOutput, setTestOutput] = useState('')

  // schemas state
  const [selSchema, setSelSchema] = useState<string | null>(null)
  const [schemaContent, setSchemaContent] = useState('')
  const [schemaTestInput, setSchemaTestInput] = useState('{ "device_id": "d1", "temperature": 23.5 }')
  const [schemaTypeName, setSchemaTypeName] = useState('SensorData')
  const [schemaTestOutput, setSchemaTestOutput] = useState('')

  const currentScript = scripts.find((s) => s.id === selScript)
  const currentSchema = schemas.find((s) => s.id === selSchema)

  const newScript = () => {
    let name = ''
    Modal.confirm({
      title: t('newScript'),
      content: <Input placeholder={t('name')} onChange={(e) => (name = e.target.value)} />,
      onOk: async () => {
        if (!name) return
        const s = { id: uuid(), name, content: DEFAULT_SCRIPT, createdAt: Date.now() }
        await store.upsertScript(s)
        setSelScript(s.id)
        setScriptContent(s.content)
      },
    })
  }

  const newSchema = () => {
    let name = ''
    let type: SchemaType = 'protobuf'
    Modal.confirm({
      title: t('newSchema'),
      content: (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input placeholder={t('name')} onChange={(e) => (name = e.target.value)} />
          <Select
            defaultValue="protobuf"
            style={{ width: '100%' }}
            onChange={(v) => (type = v as SchemaType)}
            options={[
              { value: 'protobuf', label: 'Protobuf' },
              { value: 'avro', label: 'Avro' },
            ]}
          />
        </Space>
      ),
      onOk: async () => {
        if (!name) return
        const s = {
          id: uuid(),
          name,
          type,
          content: type === 'protobuf' ? DEFAULT_PROTO : DEFAULT_AVRO,
          createdAt: Date.now(),
        }
        await store.upsertSchema(s)
        setSelSchema(s.id)
        setSchemaContent(s.content)
      },
    })
  }

  return (
    <div className="page-pad">
      <Tabs
        items={[
          {
            key: 'scripts',
            label: t('scripts'),
            children: (
              <div style={{ display: 'flex', gap: 16 }}>
                <div style={{ width: 220 }}>
                  <Button block icon={<PlusOutlined />} onClick={newScript} style={{ marginBottom: 8 }}>
                    {t('newScript')}
                  </Button>
                  <List
                    size="small"
                    dataSource={scripts}
                    renderItem={(s) => (
                      <List.Item
                        style={{ cursor: 'pointer', background: selScript === s.id ? 'rgba(52,195,136,.12)' : undefined, borderRadius: 8, paddingLeft: 8 }}
                        onClick={() => {
                          setSelScript(s.id)
                          setScriptContent(s.content)
                        }}
                        actions={[
                          <Popconfirm
                            key="d"
                            title={t('confirmDelete')}
                            onConfirm={() => store.removeScript(s.id)}
                          >
                            <DeleteOutlined />
                          </Popconfirm>,
                        ]}
                      >
                        {s.name}
                      </List.Item>
                    )}
                  />
                </div>
                {currentScript ? (
                  <div style={{ flex: 1 }}>
                    <CodeMirror
                      value={scriptContent}
                      height="300px"
                      theme={document.body.dataset.theme === 'dark' ? 'dark' : 'light'}
                      onChange={setScriptContent}
                    />
                    <Space style={{ marginTop: 8 }}>
                      <Button
                        type="primary"
                        onClick={() =>
                          store.upsertScript({ ...currentScript, content: scriptContent })
                        }
                      >
                        {t('save')}
                      </Button>
                      <Button
                        icon={<ThunderboltOutlined />}
                        onClick={() => {
                          try {
                            setTestOutput(runScript(scriptContent, testInput, 'publish'))
                          } catch (e) {
                            setTestOutput(String(e))
                          }
                        }}
                      >
                        {t('runTest')}
                      </Button>
                    </Space>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <div style={{ flex: 1 }}>
                        <div>{t('input')}</div>
                        <Input.TextArea
                          rows={4}
                          value={testInput}
                          onChange={(e) => setTestInput(e.target.value)}
                        />
                      </div>
                      <div style={{ flex: 1 }}>
                        <div>{t('output')}</div>
                        <Input.TextArea rows={4} value={testOutput} readOnly />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ flex: 1, opacity: 0.5, paddingTop: 60, textAlign: 'center' }}>
                    {t('scripts')}
                  </div>
                )}
              </div>
            ),
          },
          {
            key: 'schemas',
            label: t('schemas'),
            children: (
              <div style={{ display: 'flex', gap: 16 }}>
                <div style={{ width: 220 }}>
                  <Button block icon={<PlusOutlined />} onClick={newSchema} style={{ marginBottom: 8 }}>
                    {t('newSchema')}
                  </Button>
                  <List
                    size="small"
                    dataSource={schemas}
                    renderItem={(s) => (
                      <List.Item
                        style={{ cursor: 'pointer', background: selSchema === s.id ? 'rgba(52,195,136,.12)' : undefined, borderRadius: 8, paddingLeft: 8 }}
                        onClick={() => {
                          setSelSchema(s.id)
                          setSchemaContent(s.content)
                        }}
                        actions={[
                          <Popconfirm
                            key="d"
                            title={t('confirmDelete')}
                            onConfirm={() => store.removeSchema(s.id)}
                          >
                            <DeleteOutlined />
                          </Popconfirm>,
                        ]}
                      >
                        <Space>
                          {s.name}
                          <Tag color={s.type === 'protobuf' ? 'blue' : 'purple'}>{s.type}</Tag>
                        </Space>
                      </List.Item>
                    )}
                  />
                </div>
                {currentSchema ? (
                  <div style={{ flex: 1 }}>
                    <CodeMirror
                      value={schemaContent}
                      height="240px"
                      theme={document.body.dataset.theme === 'dark' ? 'dark' : 'light'}
                      onChange={setSchemaContent}
                    />
                    <Space style={{ marginTop: 8 }}>
                      <Button
                        type="primary"
                        onClick={() =>
                          store.upsertSchema({ ...currentSchema, content: schemaContent })
                        }
                      >
                        {t('save')}
                      </Button>
                      {currentSchema.type === 'protobuf' && (
                        <Input
                          placeholder="Message Type"
                          value={schemaTypeName}
                          onChange={(e) => setSchemaTypeName(e.target.value)}
                          style={{ width: 160 }}
                        />
                      )}
                      <Button
                        icon={<ThunderboltOutlined />}
                        onClick={() => {
                          try {
                            const bytes = applySchemaEncode(
                              { ...currentSchema, content: schemaContent },
                              schemaTypeName,
                              schemaTestInput,
                            )
                            const decoded = applySchemaDecode(
                              { ...currentSchema, content: schemaContent },
                              schemaTypeName,
                              bytes,
                            )
                            setSchemaTestOutput(
                              `base64: ${bytesToBase64(bytes)}\n\ndecoded:\n${decoded}`,
                            )
                          } catch (e) {
                            setSchemaTestOutput(String(e))
                            toast.error(String(e))
                          }
                        }}
                      >
                        {t('runTest')}
                      </Button>
                    </Space>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <div style={{ flex: 1 }}>
                        <div>{t('input')} (JSON)</div>
                        <Input.TextArea
                          rows={5}
                          value={schemaTestInput}
                          onChange={(e) => setSchemaTestInput(e.target.value)}
                        />
                      </div>
                      <div style={{ flex: 1 }}>
                        <div>{t('output')}</div>
                        <Input.TextArea rows={5} value={schemaTestOutput} readOnly />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ flex: 1, opacity: 0.5, paddingTop: 60, textAlign: 'center' }}>
                    {t('schemas')}
                  </div>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  )
}
