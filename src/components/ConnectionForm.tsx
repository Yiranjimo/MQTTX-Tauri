// Connection form drawer: general / SSL / last will / MQTT 5.0 properties
import { useEffect } from 'react'
import {
  Button,
  Collapse,
  Drawer,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Switch,
} from 'antd'
import { MinusCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { useTranslation } from 'react-i18next'
import { v4 as uuid } from 'uuid'
import type { Connection } from '../types'
import { defaultConnection } from '../types'
import { useApp } from '../stores/app'

interface Props {
  open: boolean
  editing: Connection | null
  onClose: () => void
}

interface FormShape {
  name: string
  clientId: string
  protocol: Connection['protocol']
  host: string
  port: number
  path: string
  mqttVersion: Connection['mqttVersion']
  username: string
  password: string
  keepalive: number
  cleanStart: boolean
  connectTimeout: number
  autoReconnect: boolean
  reconnectPeriod: number
  collectionId: string | null
  sslEnabled: boolean
  verifyServer: boolean
  caPath?: string
  certPath?: string
  keyPath?: string
  alpn?: string
  willTopic?: string
  willPayload?: string
  willQos?: 0 | 1 | 2
  willRetain?: boolean
  sessionExpiryInterval?: number
  receiveMaximum?: number
  maximumPacketSize?: number
  topicAliasMaximum?: number
  requestResponseInformation?: boolean
  requestProblemInformation?: boolean
  userProperties?: { key: string; value: string }[]
}

function toForm(c: Connection): FormShape {
  return {
    name: c.name,
    clientId: c.clientId,
    protocol: c.protocol,
    host: c.host,
    port: c.port,
    path: c.path,
    mqttVersion: c.mqttVersion,
    username: c.username,
    password: c.password,
    keepalive: c.keepalive,
    cleanStart: c.cleanStart,
    connectTimeout: c.connectTimeout,
    autoReconnect: c.autoReconnect,
    reconnectPeriod: c.reconnectPeriod,
    collectionId: c.collectionId,
    sslEnabled: c.ssl.enabled,
    verifyServer: c.ssl.verifyServer,
    caPath: c.ssl.caPath,
    certPath: c.ssl.certPath,
    keyPath: c.ssl.keyPath,
    alpn: c.ssl.alpn?.join(','),
    willTopic: c.will?.topic,
    willPayload: c.will?.payload,
    willQos: c.will?.qos ?? 0,
    willRetain: c.will?.retain ?? false,
    sessionExpiryInterval: c.properties?.sessionExpiryInterval,
    receiveMaximum: c.properties?.receiveMaximum,
    maximumPacketSize: c.properties?.maximumPacketSize,
    topicAliasMaximum: c.properties?.topicAliasMaximum,
    requestResponseInformation: c.properties?.requestResponseInformation,
    requestProblemInformation: c.properties?.requestProblemInformation,
    userProperties: c.properties?.userProperties?.map(([key, value]) => ({ key, value })),
  }
}

const defaultPorts: Record<string, number> = { mqtt: 1883, mqtts: 8883, ws: 8083, wss: 8084 }

export default function ConnectionForm({ open, editing, onClose }: Props) {
  const { t } = useTranslation()
  const [form] = Form.useForm<FormShape>()
  const upsertConnection = useApp((s) => s.upsertConnection)
  const collections = useApp((s) => s.collections)

  useEffect(() => {
    if (!open) return
    if (editing) form.setFieldsValue(toForm(editing))
    else form.setFieldsValue(toForm({ ...defaultConnection(), id: '', createdAt: 0 } as Connection))
  }, [open, editing, form])

  const protocol = Form.useWatch('protocol', form)
  const mqttVersion = Form.useWatch('mqttVersion', form)
  const sslEnabled = Form.useWatch('sslEnabled', form)

  const submit = async () => {
    const v = await form.validateFields()
    const conn: Connection = {
      id: editing?.id ?? uuid(),
      createdAt: editing?.createdAt ?? Date.now(),
      orderNo: editing?.orderNo ?? Date.now(),
      collectionId: v.collectionId ?? null,
      name: v.name,
      clientId: v.clientId,
      protocol: v.protocol,
      host: v.host,
      port: v.port,
      path: v.path ?? '/mqtt',
      mqttVersion: v.mqttVersion,
      username: v.username ?? '',
      password: v.password ?? '',
      keepalive: v.keepalive,
      cleanStart: v.cleanStart,
      connectTimeout: v.connectTimeout,
      autoReconnect: v.autoReconnect,
      reconnectPeriod: v.reconnectPeriod,
      ssl: {
        enabled: v.sslEnabled,
        verifyServer: v.verifyServer,
        caPath: v.caPath,
        certPath: v.certPath,
        keyPath: v.keyPath,
        alpn: v.alpn ? v.alpn.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
      },
      will: v.willTopic
        ? {
            topic: v.willTopic,
            payload: v.willPayload ?? '',
            qos: v.willQos ?? 0,
            retain: v.willRetain ?? false,
          }
        : null,
      properties:
        v.mqttVersion === '5.0'
          ? {
              sessionExpiryInterval: v.sessionExpiryInterval,
              receiveMaximum: v.receiveMaximum,
              maximumPacketSize: v.maximumPacketSize,
              topicAliasMaximum: v.topicAliasMaximum,
              requestResponseInformation: v.requestResponseInformation,
              requestProblemInformation: v.requestProblemInformation,
              userProperties: v.userProperties
                ?.filter((p) => p?.key)
                .map((p) => [p.key, p.value] as [string, string]),
            }
          : null,
    }
    await upsertConnection(conn)
    onClose()
  }

  return (
    <Drawer
      title={editing ? t('editConnection') : t('newConnection')}
      width={520}
      open={open}
      onClose={onClose}
      extra={
        <Space>
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button type="primary" onClick={submit}>
            {t('save')}
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" size="small">
        <Form.Item name="name" label={t('name')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Space.Compact block>
          <Form.Item name="protocol" label="Protocol" style={{ width: 110 }}>
            <Select
              options={['mqtt', 'mqtts', 'ws', 'wss'].map((p) => ({ value: p, label: `${p}://` }))}
              onChange={(p: string) => form.setFieldValue('port', defaultPorts[p])}
            />
          </Form.Item>
          <Form.Item
            name="host"
            label={t('host')}
            style={{ flex: 1 }}
            rules={[{ required: true }]}
          >
            <Input />
          </Form.Item>
          <Form.Item name="port" label={t('port')} style={{ width: 100 }} rules={[{ required: true }]}>
            <InputNumber min={1} max={65535} style={{ width: '100%' }} />
          </Form.Item>
        </Space.Compact>
        {(protocol === 'ws' || protocol === 'wss') && (
          <Form.Item name="path" label={t('path')}>
            <Input placeholder="/mqtt" />
          </Form.Item>
        )}
        <Form.Item name="clientId" label={t('clientId')} rules={[{ required: true }]}>
          <Input
            suffix={
              <Button
                size="small"
                type="text"
                title={t('refreshClientId')}
                icon={<ReloadOutlined />}
                onClick={() =>
                  form.setFieldValue('clientId', `mqttx_${Math.random().toString(16).slice(2, 10)}`)
                }
              />
            }
          />
        </Form.Item>
        <Space style={{ display: 'flex' }} align="start">
          <Form.Item name="username" label={t('username')} style={{ flex: 1 }}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="password" label={t('password')} style={{ flex: 1 }}>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Space>
        <Space align="start">
          <Form.Item name="mqttVersion" label={t('mqttVersion')}>
            <Radio.Group
              options={[
                { value: '3.1.1', label: '3.1.1' },
                { value: '5.0', label: '5.0' },
              ]}
              optionType="button"
            />
          </Form.Item>
          <Form.Item name="keepalive" label={t('keepalive')}>
            <InputNumber min={0} />
          </Form.Item>
          <Form.Item name="connectTimeout" label={t('connectTimeout')}>
            <InputNumber min={1} />
          </Form.Item>
        </Space>
        <Space size="large">
          <Form.Item name="cleanStart" label={t('cleanStart')} valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="autoReconnect" label={t('autoReconnect')} valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="reconnectPeriod" label={t('reconnectPeriod')}>
            <InputNumber min={1} />
          </Form.Item>
        </Space>
        <Form.Item name="collectionId" label={t('newCollection')}>
          <Select
            allowClear
            placeholder="-"
            options={collections.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Form.Item>

        <Collapse
          size="small"
          items={[
            {
              key: 'ssl',
              label: t('sslTls'),
              children: (
                <>
                  <Space size="large">
                    <Form.Item name="sslEnabled" label={t('enableSsl')} valuePropName="checked">
                      <Switch />
                    </Form.Item>
                    <Form.Item name="verifyServer" label={t('verifyServer')} valuePropName="checked">
                      <Switch disabled={!sslEnabled} />
                    </Form.Item>
                  </Space>
                  <Form.Item name="caPath" label={t('caFile')}>
                    <Input disabled={!sslEnabled} placeholder="C:\path\ca.pem" />
                  </Form.Item>
                  <Form.Item name="certPath" label={t('certFile')}>
                    <Input disabled={!sslEnabled} placeholder="C:\path\client.pem" />
                  </Form.Item>
                  <Form.Item name="keyPath" label={t('keyFile')}>
                    <Input disabled={!sslEnabled} placeholder="C:\path\client.key" />
                  </Form.Item>
                  <Form.Item name="alpn" label="ALPN">
                    <Input disabled={!sslEnabled} placeholder="mqtt,x-amzn-mqtt-ca" />
                  </Form.Item>
                </>
              ),
            },
            {
              key: 'will',
              label: t('lastWill'),
              children: (
                <>
                  <Form.Item name="willTopic" label={t('willTopic')}>
                    <Input placeholder="offline/topic" />
                  </Form.Item>
                  <Form.Item name="willPayload" label={t('willPayload')}>
                    <Input.TextArea rows={2} />
                  </Form.Item>
                  <Space size="large">
                    <Form.Item name="willQos" label={t('willQos')}>
                      <Radio.Group
                        options={[0, 1, 2].map((q) => ({ value: q, label: String(q) }))}
                        optionType="button"
                      />
                    </Form.Item>
                    <Form.Item name="willRetain" label={t('willRetain')} valuePropName="checked">
                      <Switch />
                    </Form.Item>
                  </Space>
                </>
              ),
            },
            ...(mqttVersion === '5.0'
              ? [
                  {
                    key: 'props',
                    label: t('advanced'),
                    children: (
                      <>
                        <Space wrap>
                          <Form.Item name="sessionExpiryInterval" label={t('sessionExpiry')}>
                            <InputNumber min={0} />
                          </Form.Item>
                          <Form.Item name="receiveMaximum" label={t('receiveMaximum')}>
                            <InputNumber min={1} />
                          </Form.Item>
                          <Form.Item name="maximumPacketSize" label={t('maximumPacketSize')}>
                            <InputNumber min={1} />
                          </Form.Item>
                          <Form.Item name="topicAliasMaximum" label={t('topicAliasMaximum')}>
                            <InputNumber min={0} />
                          </Form.Item>
                        </Space>
                        <Space size="large">
                          <Form.Item
                            name="requestResponseInformation"
                            label={t('requestResponseInfo')}
                            valuePropName="checked"
                          >
                            <Switch />
                          </Form.Item>
                          <Form.Item
                            name="requestProblemInformation"
                            label={t('requestProblemInfo')}
                            valuePropName="checked"
                          >
                            <Switch />
                          </Form.Item>
                        </Space>
                        <div style={{ marginBottom: 8 }}>{t('userProperties')}</div>
                        <Form.List name="userProperties">
                          {(fields, { add, remove }) => (
                            <>
                              {fields.map((field) => (
                                <Space key={field.key} align="baseline">
                                  <Form.Item name={[field.name, 'key']} rules={[{ required: true }]}>
                                    <Input placeholder="key" />
                                  </Form.Item>
                                  <Form.Item name={[field.name, 'value']}>
                                    <Input placeholder="value" />
                                  </Form.Item>
                                  <MinusCircleOutlined onClick={() => remove(field.name)} />
                                </Space>
                              ))}
                              <Button
                                type="dashed"
                                size="small"
                                icon={<PlusOutlined />}
                                onClick={() => add()}
                              >
                                {t('userProperties')}
                              </Button>
                            </>
                          )}
                        </Form.List>
                      </>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Form>
    </Drawer>
  )
}
