import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './app/App'
import { applyTheme } from '@/shared/lib/theme'
import '@/shared/styles/index.css'

applyTheme()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
