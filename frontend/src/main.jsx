import React from 'react'
import ReactDOM from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import App from './App.jsx'
import { initNative } from './native.js'
import { applyTheme } from './hooks/useTheme'
import { maintenanceOn } from './lib/maintenance'

// VITE_MAINTENANCE=true (build time): the web build shows one static "under construction" screen instead of the app, so no router, no auth and no API
// call runs. The Android app is never affected (maintenanceOn is false there). Off by default, and then this is exactly the old startup.
const maintenance = maintenanceOn(import.meta.env.VITE_MAINTENANCE, Capacitor.isNativePlatform())
const root = ReactDOM.createRoot(document.getElementById('root'))

if (maintenance) {
  import('./Maintenance.jsx').then(m => root.render(<m.default />))   // lazy: a normal build never downloads it
} else {
  applyTheme()   // saved light/dark choice, before first paint
  initNative()   // Android (Capacitor) setup — no-op in the browser
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}
