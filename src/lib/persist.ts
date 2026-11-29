import type { AppState } from '../types'
import { buildSeedState } from './seed'

const STORAGE_KEY = 'glab.state.v1'

interface StoredPayload {
  version?: number
  data?: AppState
}

export function loadState(): AppState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredPayload
    if (!parsed?.data?.members?.length) return null
    return parsed.data
  } catch {
    return null
  }
}

export function saveState(state: AppState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, data: state }))
  } catch {
    /* storage can be unavailable in private mode — the session still works in memory */
  }
}

export async function initializeState(): Promise<AppState> {
  return loadState() ?? (await buildSeedState())
}
