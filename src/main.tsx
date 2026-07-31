import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./i18n";

// Disable browser default context menu, but allow custom context menus (e.g. subscription items)
document.addEventListener('contextmenu', (e) => {
  const target = e.target as HTMLElement
  if (target.closest('.sub-item')) return // allow subscription right-click menu
  e.preventDefault()
})

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
