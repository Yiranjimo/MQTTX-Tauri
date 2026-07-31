import {
  ApiOutlined,
  CodeOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
  RobotOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import { Tooltip } from 'antd'
import { useTranslation } from 'react-i18next'

export type PageKey = 'connections' | 'scripts' | 'log' | 'copilot' | 'settings' | 'about'

const items: { key: PageKey; icon: React.ReactNode; label: string }[] = [
  { key: 'connections', icon: <ApiOutlined />, label: 'connections' },
  { key: 'scripts', icon: <CodeOutlined />, label: 'scripts' },
  { key: 'copilot', icon: <RobotOutlined />, label: 'copilot' },
  { key: 'log', icon: <FileTextOutlined />, label: 'log' },
]

const bottomItems: { key: PageKey; icon: React.ReactNode; label: string }[] = [
  { key: 'settings', icon: <SettingOutlined />, label: 'settings' },
  { key: 'about', icon: <InfoCircleOutlined />, label: 'about' },
]

export default function Sidebar({
  page,
  onChange,
}: {
  page: PageKey
  onChange: (p: PageKey) => void
}) {
  const { t } = useTranslation()
  const render = (list: typeof items) =>
    list.map((it) => (
      <Tooltip key={it.key} title={t(it.label)} placement="right">
        <div
          className={`nav-btn ${page === it.key ? 'active' : ''}`}
          onClick={() => onChange(it.key)}
        >
          {it.icon}
        </div>
      </Tooltip>
    ))

  return (
    <nav className="sidebar">
      <div className="logo-dot">MX</div>
      {render(items)}
      <div className="spacer" />
      {render(bottomItems)}
    </nav>
  )
}
