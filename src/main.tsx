import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { StoreProvider } from './lib/store'
import { api } from './lib/api'

async function bootstrap() {
  const container = document.getElementById('root')
  if (!container) throw new Error('Root element not found')
  const root = createRoot(container)

  try {
    const initialState = await api.fetchState()
    root.render(
      <StrictMode>
        <StoreProvider initialState={initialState}>
          <App />
        </StoreProvider>
      </StrictMode>,
    )
  } catch (error) {
    root.render(<ServerUnavailable message={(error as Error).message} />)
  }
}

function ServerUnavailable({ message }: { message: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f6f8fa] p-6 text-center">
      <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">Project server is not running</h1>
        <p className="mt-2 text-sm text-slate-500">{message}</p>
        <p className="mt-4 text-xs text-slate-400">
          Start it with <code className="rounded bg-slate-100 px-1 py-0.5">bun run dev</code>, then
          reload this page.
        </p>
      </div>
    </div>
  )
}

void bootstrap()
