import type { ApiResponse, Category, Priority } from '../types'

export interface TaskDraft {
  title: string
  description?: string
  category: Category
  priority: Priority
  points: number
  assignees?: string[]
  due?: string
  attachmentFileId?: string
}

export interface TaskPatch {
  title?: string
  description?: string
  category?: Category
  priority?: Priority
  points?: number
  due?: string
  assignees?: string[]
}

async function request(path: string, init: RequestInit = {}): Promise<ApiResponse> {
  try {
    const response = await fetch(path, { credentials: 'same-origin', ...init })
    const data = (await response.json().catch(() => null)) as ApiResponse | null
    if (!data) return { ok: false, error: 'The server sent an unexpected response.' }
    return data
  } catch {
    return { ok: false, error: 'Could not reach the project server.' }
  }
}

function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function formRequest(body: FormData): RequestInit {
  return { method: 'POST', body }
}

export const api = {
  fetchState: async () => {
    const result = await request('/api/state')
    if (!result.state) throw new Error(result.error ?? 'Could not load workspace data.')
    return result.state
  },

  signIn: (identifier: string, password: string) =>
    request('/api/auth/signin', jsonRequest('POST', { identifier, password })),

  signUp: (input: { name: string; email: string; username: string; password: string }) =>
    request('/api/auth/signup', jsonRequest('POST', input)),

  signOut: () => request('/api/auth/signout', { method: 'POST' }),

  requestReset: (identifier: string) =>
    request('/api/auth/reset/request', jsonRequest('POST', { identifier })),

  confirmReset: (identifier: string, code: string, password: string) =>
    request('/api/auth/reset/confirm', jsonRequest('POST', { identifier, code, password })),

  createRoom: (input: { title: string; description: string }) =>
    request('/api/rooms', jsonRequest('POST', input)),

  joinRoom: (code: string) => request('/api/rooms/join', jsonRequest('POST', { code })),

  removeRoom: (roomId: string) =>
    request(`/api/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' }),

  addTask: (roomId: string, draft: TaskDraft) =>
    request(`/api/rooms/${encodeURIComponent(roomId)}/tasks`, jsonRequest('POST', draft)),

  splitTasks: (roomId: string, input: { notes: string; count: number }) =>
    request(
      `/api/rooms/${encodeURIComponent(roomId)}/ai/split`,
      jsonRequest('POST', input),
    ),

  updateTask: (taskId: string, patch: TaskPatch) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}`, jsonRequest('PATCH', patch)),

  deleteTask: (taskId: string) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' }),

  moveTask: (taskId: string, direction: -1 | 1) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/move`, jsonRequest('POST', { direction })),

  setTaskStatus: (taskId: string, status: string) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/status`, jsonRequest('POST', { status })),

  importRoom: (roomId: string, tasks: unknown[]) =>
    request(`/api/rooms/${encodeURIComponent(roomId)}/import`, jsonRequest('POST', { tasks })),

  resetRoom: (roomId: string) =>
    request(`/api/rooms/${encodeURIComponent(roomId)}/reset`, { method: 'POST' }),

  submitForApproval: (taskId: string) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/submit`, { method: 'POST' }),

  requestRevision: (taskId: string, note: string) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/revision`, jsonRequest('POST', { note })),

  submitWork: (taskId: string, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request(`/api/tasks/${encodeURIComponent(taskId)}/submissions`, formRequest(form))
  },

  deleteSubmission: (taskId: string, submissionId: string) =>
    request(
      `/api/tasks/${encodeURIComponent(taskId)}/submissions/${encodeURIComponent(submissionId)}`,
      { method: 'DELETE' },
    ),

  addComment: (taskId: string, body: string) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/comments`, jsonRequest('POST', { body })),

  deleteComment: (commentId: string) =>
    request(`/api/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' }),

  restoreTask: (taskId: string) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/restore`, { method: 'POST' }),

  markNotificationsRead: (ids?: string[]) =>
    request('/api/notifications/read', jsonRequest('POST', { ids })),

  pingPresence: async (): Promise<string[] | null> => {
    try {
      const response = await fetch('/api/presence', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      if (!response.ok) return null
      const data = (await response.json()) as { online?: unknown }
      return Array.isArray(data.online)
        ? (data.online as unknown[]).filter((value): value is string => typeof value === 'string')
        : null
    } catch {
      return null
    }
  },

  upload: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request('/api/uploads', formRequest(form))
  },

  fileUrl: (id: string) => `/api/files/${encodeURIComponent(id)}`,
}
