import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/sora'
import './index.css'
import { applyTheme } from './lib/theme'

import { App } from './App'
import { StoreProvider } from './data/store'
import { UIProvider } from './components/layout/ui-state'
import { FeedbackProvider } from './components/ui'
import { ErrorBoundary } from './components/ErrorBoundary'

applyTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <StoreProvider>
        <FeedbackProvider>
          <UIProvider>
            <App />
          </UIProvider>
        </FeedbackProvider>
      </StoreProvider>
    </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)

// App instalable y disponible sin señal (sólo en la versión compilada; en desarrollo molestaría con copias viejas).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {}) })
}

// El asesor con IA se quitó: borra la clave y la conversación que hayan quedado guardadas en el dispositivo.
try { for (const k of ['agromanager:claude-key', 'agromanager:asesor-chat', 'agromanager:asesor-gasto', 'agromanager:asesor-tope']) localStorage.removeItem(k) } catch { /* sin acceso al almacenamiento */ }
