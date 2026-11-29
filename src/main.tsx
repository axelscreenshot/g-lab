import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { StoreProvider } from './lib/store'
import { initializeState } from './lib/persist'

async function bootstrap() {
  const initialState = await initializeState()
  const container = document.getElementById('root')
  if (!container) throw new Error('Root element not found')

  createRoot(container).render(
    <StrictMode>
      <StoreProvider initialState={initialState}>
        <App />
      </StoreProvider>
    </StrictMode>,
  )
}

void bootstrap()
