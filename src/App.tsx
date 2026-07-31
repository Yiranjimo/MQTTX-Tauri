import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, ConfigProvider, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import enUS from 'antd/locale/en_US'
import { useTranslation } from 'react-i18next'
import TitleBar from './components/TitleBar'
import Sidebar, { type PageKey } from './components/Sidebar'
import ConnectionsPage from './pages/ConnectionsPage'
import ScriptsPage from './pages/ScriptsPage'
import LogPage from './pages/LogPage'
import CopilotPage from './pages/CopilotPage'
import SettingsPage from './pages/SettingsPage'
import AboutPage from './pages/AboutPage'
import { useApp } from './stores/app'
import './App.css'

export default function App() {
  const [page, setPage] = useState<PageKey>('connections')
  const { i18n } = useTranslation()
  const ready = useApp((s) => s.ready)
  const settings = useApp((s) => s.settings)
  const init = useApp((s) => s.init)

  useEffect(() => {
    void init().then(() => {
      // deep link from "open in new window": /?conn=<id>
      const connId = new URLSearchParams(window.location.search).get('conn')
      if (connId) useApp.getState().setActiveConnection(connId)
    })
  }, [init])

  useEffect(() => {
    if (settings.language !== i18n.language) void i18n.changeLanguage(settings.language)
  }, [settings.language, i18n])

  const isDark = useMemo(() => {
    if (settings.theme === 'auto') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
    }
    return settings.theme === 'dark'
  }, [settings.theme])

  useEffect(() => {
    document.body.dataset.theme = isDark ? 'dark' : 'light'
  }, [isDark])

  return (
    <ConfigProvider
      locale={settings.language === 'zh' ? zhCN : enUS}
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: '#34c388',
          borderRadius: 8,
        },
      }}
    >
      <AntApp>
        <div className="app-container">
          <TitleBar />
          <div className="app-shell">
            <Sidebar page={page} onChange={setPage} />
            <main className="app-main">
              {ready && (
                <>
                  <div style={{ display: page === 'connections' ? 'contents' : 'none' }}>
                    <ConnectionsPage />
                  </div>
                  {page === 'scripts' && <ScriptsPage />}
                  {page === 'log' && <LogPage />}
                  {page === 'copilot' && <CopilotPage />}
                  {page === 'settings' && <SettingsPage />}
                  {page === 'about' && <AboutPage />}
                </>
              )}
            </main>
          </div>
        </div>
      </AntApp>
    </ConfigProvider>
  )
}
