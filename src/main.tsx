import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import { applyTheme } from './lib/theme'

applyTheme()
import { App } from './App'
import { StoreProvider } from './data/store'
import { UIProvider } from './components/layout/ui-state'
import { FeedbackProvider } from './components/ui'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <StoreProvider>
        <FeedbackProvider>
          <UIProvider>
            <App />
          </UIProvider>
        </FeedbackProvider>
      </StoreProvider>
    </BrowserRouter>
  </StrictMode>,
)

// App instalable y disponible sin señal (sólo en la versión compilada; en desarrollo molestaría con copias viejas).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}
