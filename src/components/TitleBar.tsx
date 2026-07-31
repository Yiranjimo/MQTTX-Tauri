import { useState, useCallback } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'

const appWindow = getCurrentWindow()

export default function TitleBar() {
  const [maximized, setMaximized] = useState(false)

  const handleMinimize = useCallback(() => {
    void appWindow.minimize()
  }, [])

  const handleToggleMaximize = useCallback(async () => {
    await appWindow.toggleMaximize()
    const isMax = await appWindow.isMaximized()
    setMaximized(isMax)
  }, [])

  const handleClose = useCallback(() => {
    void appWindow.close()
  }, [])

  return (
    <div className="titlebar" data-tauri-drag-region>
      <div className="titlebar-title" data-tauri-drag-region>
        <img src="/mqr-mqtt-icon.svg" alt="" className="titlebar-icon" />
        <span className="titlebar-text">MQTTX Tauri</span>
      </div>
      <div className="titlebar-controls">
        <button className="titlebar-btn" onClick={handleMinimize} title="Minimize">
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect y="4.5" width="10" height="1" fill="currentColor" />
          </svg>
        </button>
        <button className="titlebar-btn" onClick={handleToggleMaximize} title="Maximize">
          {maximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10">
              <path d="M2 0h6v2h2v6H8v2H0V4h2V0zm1 1v2h5v5h1V1H3zm-2 3v6h6V4H1z" fill="currentColor" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1" />
            </svg>
          )}
        </button>
        <button className="titlebar-btn close" onClick={handleClose} title="Close">
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M1 0L5 4L9 0L10 1L6 5L10 9L9 10L5 6L1 10L0 9L4 5L0 1Z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
  )
}
