import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { initNative } from './native.js'
import { applyTheme } from './hooks/useTheme'

applyTheme()   // saved light/dark choice, before first paint

// Android (Capacitor) setup — no-op in the browser
initNative()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
