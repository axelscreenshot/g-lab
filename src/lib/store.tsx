import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type {
  ApiResponse,
  AppState,
  Category,
  Member,
  PersonalTaskColor,
  Priority,
  Status,
} from '../types'
import type { RoomBackupTask } from './backup'
import { api, type TaskPatch } from './api'

interface AuthResult {
  ok: boolean
  error?: string
}

interface SignUpInput {
  name: string
  email: string
  username: string
  password: string
}

interface CreateRoomInput {
  title: string
  description: string
}

interface ProfileInput {
  displayName: string
  bio: string
}

interface RoomProfileInput {
  title?: string
  description: string
}

interface AddTaskInput {
  title: string
  description?: string
  category: Category
  priority: Priority
  points: number
  assignees?: string[]
  due?: string
  attachment?: File
}

interface RoomResult {
  ok: boolean
  error?: string
  roomId?: string
}

interface UndoState {
  taskIds: string[]
  label: string
}

interface MoveResult {
  ok: boolean
  error?: string
}

interface ResetResult {
  ok: boolean
  error?: string
  devCode?: string
}

interface StoreValue {
  state: AppState
  currentUser: Member | null
  toast: string
  onlineIds: string[]
  undo: UndoState | null
  notify: (message: string) => void
  signIn: (identifier: string, password: string) => Promise<AuthResult>
  signUp: (input: SignUpInput) => Promise<AuthResult>
  signOut: () => Promise<void>
  requestReset: (identifier: string) => Promise<ResetResult>
  confirmReset: (identifier: string, code: string, password: string) => Promise<AuthResult>
  createRoom: (input: CreateRoomInput) => Promise<RoomResult>
  updateProfile: (input: ProfileInput, avatarFile?: File | null) => Promise<MoveResult>
  updateRoomProfile: (
    roomId: string,
    input: RoomProfileInput,
    iconFile?: File | null,
  ) => Promise<MoveResult>
  addMyTask: (input: {
    title: string
    description: string
    color: PersonalTaskColor
    due?: string | null
    attachment?: File | null
  }) => Promise<MoveResult>
  updateMyTask: (
    taskId: string,
    patch: { title?: string; due?: string | null; done?: boolean },
  ) => Promise<MoveResult>
  deleteMyTask: (taskId: string) => Promise<MoveResult>
  joinRoom: (code: string) => Promise<RoomResult>
  removeRoom: (roomId: string) => Promise<void>
  removeMember: (
    roomId: string,
    memberId: string,
    options: { taskAction: 'delete' | 'reassign' },
  ) => Promise<MoveResult>
  addTask: (roomId: string, input: AddTaskInput) => Promise<MoveResult>
  sendChatMessage: (roomId: string, body: string, attachmentId?: string | null) => Promise<MoveResult>
  sendDirectMessage: (memberId: string, body: string, attachmentId?: string | null) => Promise<MoveResult>
  addTasks: (
    roomId: string,
    inputs: AddTaskInput[],
  ) => Promise<{ ok: boolean; added: number; error?: string }>
  updateTask: (taskId: string, patch: TaskPatch) => Promise<MoveResult>
  moveTask: (roomId: string, taskId: string, direction: -1 | 1) => Promise<MoveResult>
  moveTaskTo: (taskId: string, status: Status) => Promise<MoveResult>
  deleteTasks: (
    taskIds: string[],
  ) => Promise<{ ok: boolean; deleted: number; error?: string }>
  importTasks: (roomId: string, tasks: RoomBackupTask[]) => Promise<MoveResult>
  resetRoom: (roomId: string) => Promise<MoveResult>
  submitWork: (roomId: string, taskId: string, file: File) => Promise<MoveResult>
  submitForApproval: (roomId: string, taskId: string) => Promise<MoveResult>
  requestRevision: (roomId: string, taskId: string, note: string) => Promise<MoveResult>
  deleteTask: (roomId: string, taskId: string) => Promise<MoveResult>
  undoDelete: () => Promise<void>
  addComment: (taskId: string, body: string) => Promise<MoveResult>
  deleteComment: (commentId: string) => Promise<MoveResult>
  deleteSubmission: (taskId: string, submissionId: string) => Promise<MoveResult>
  markRead: (ids: string[]) => Promise<void>
  markAllRead: () => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)

/** Realtime SSE is primary; this poll only repairs a dropped stream. */
const POLL_INTERVAL_MS = 15000
const PRESENCE_INTERVAL_MS = 15000
const UNDO_NOTICE_DURATION_MS = 5000

export function StoreProvider({
  initialState,
  children,
}: {
  initialState: AppState
  children: ReactNode
}) {
  const [state, setState] = useState<AppState>(initialState)
  const [toast, setToast] = useState('')
  const [onlineIds, setOnlineIds] = useState<string[]>([])
  const [undo, setUndo] = useState<UndoState | null>(null)
  const presenceClientId = useRef(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  const timer = useRef<number | undefined>(undefined)
  const undoTimer = useRef<number | undefined>(undefined)
  const stateRef = useRef(state)

  useEffect(() => {
    stateRef.current = state
  }, [state])

  const notify = useCallback((message: string) => {
    setToast(message)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 2400)
  }, [])

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
      if (undoTimer.current) window.clearTimeout(undoTimer.current)
    }
  }, [])

  const settle = useCallback(
    (result: ApiResponse, fallback: string): MoveResult => {
      if (result.state) setState(result.state)
      if (!result.ok) {
        const message = result.error ?? fallback
        notify(message)
        return { ok: false, error: message }
      }
      if (result.message) notify(result.message)
      return { ok: true }
    },
    [notify],
  )

  const offerUndo = useCallback((next: UndoState) => {
    setUndo(next)
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_NOTICE_DURATION_MS)
  }, [])

  const refreshState = useCallback(async () => {
    try {
      const next = await api.fetchState()
      if (next.version !== stateRef.current.version) setState(next)
    } catch {
      /* the server may be restarting — the next poll or push will retry */
    }
  }, [])

  // Server-sent events: board changes and presence arrive without a reload.
  useEffect(() => {
    if (!state.sessionUserId) return undefined
    let source: EventSource | null = null
    let retry: number | undefined
    let stopped = false

    const connect = () => {
      const clientId = presenceClientId.current
      source = new EventSource(`/api/events?clientId=${encodeURIComponent(clientId)}`)

      source.onopen = () => {
        // Reconnects should restore presence without waiting for the next heartbeat.
        void api.pingPresence(clientId)
      }

      source.addEventListener('presence', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as { online?: unknown }
          if (Array.isArray(data.online)) {
            setOnlineIds(
              (data.online as unknown[]).filter(
                (value): value is string => typeof value === 'string',
              ),
            )
          }
        } catch {
          /* ignore malformed frames */
        }
      })

      source.addEventListener('state', (event) => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as { version?: unknown }
          if (typeof data.version === 'number' && data.version !== stateRef.current.version) {
            void refreshState()
          }
        } catch {
          /* ignore malformed frames */
        }
      })

      source.onerror = () => {
        source?.close()
        if (!stopped) retry = window.setTimeout(connect, 3000)
      }
    }

    connect()

    return () => {
      stopped = true
      if (retry) window.clearTimeout(retry)
      source?.close()
    }
  }, [refreshState, state.sessionUserId])

  // Presence heartbeat (also powers the offline fallback refresh).
  useEffect(() => {
    if (!state.sessionUserId) {
      setOnlineIds([])
      return undefined
    }
    let active = true
    const clientId = presenceClientId.current

    const ping = async () => {
      const online = await api.pingPresence(clientId)
      if (active && online) setOnlineIds(online)
    }

    void ping()
    const interval = window.setInterval(() => void ping(), PRESENCE_INTERVAL_MS)
    const onVisible = () => {
      if (document.hidden) return
      void ping()
      void refreshState()
    }
    const onPageHide = () => api.leavePresence(clientId)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', onPageHide)
    window.addEventListener('pageshow', onVisible)

    return () => {
      active = false
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', onPageHide)
      window.removeEventListener('pageshow', onVisible)
      api.leavePresence(clientId)
    }
  }, [refreshState, state.sessionUserId])

  useEffect(() => {
    if (!state.sessionUserId) return undefined
    const interval = window.setInterval(() => void refreshState(), POLL_INTERVAL_MS)
    return () => window.clearInterval(interval)
  }, [refreshState, state.sessionUserId])

  const currentUser = state.members.find((member) => member.id === state.sessionUserId) ?? null

  const signIn = useCallback(
    async (identifier: string, password: string): Promise<AuthResult> => {
      const result = await api.signIn(identifier, password)
      const settled = settle(result, 'Could not sign in.')
      return settled.ok ? { ok: true } : { ok: false, error: settled.error }
    },
    [settle],
  )

  const signUp = useCallback(
    async (input: SignUpInput): Promise<AuthResult> => {
      const result = await api.signUp(input)
      const settled = settle(result, 'Could not create the account.')
      return settled.ok ? { ok: true } : { ok: false, error: settled.error }
    },
    [settle],
  )

  const signOut = useCallback(async () => {
    const result = await api.signOut()
    settle(result, 'Could not sign out.')
  }, [settle])

  const requestReset = useCallback(
    async (identifier: string): Promise<ResetResult> => {
      const result = await api.requestReset(identifier)
      if (!result.ok) {
        const message = result.error ?? 'Could not start the reset.'
        notify(message)
        return { ok: false, error: message }
      }
      notify(result.message ?? 'Reset code created.')
      return { ok: true, devCode: result.devCode }
    },
    [notify],
  )

  const confirmReset = useCallback(
    async (identifier: string, code: string, password: string): Promise<AuthResult> => {
      const result = await api.confirmReset(identifier, code, password)
      const settled = settle(result, 'Could not update the password.')
      return settled.ok ? { ok: true } : { ok: false, error: settled.error }
    },
    [settle],
  )

  const createRoom = useCallback(
    async (input: CreateRoomInput): Promise<RoomResult> => {
      const result = await api.createRoom(input)
      const settled = settle(result, 'Could not create the room.')
      return settled.ok ? { ok: true, roomId: result.roomId } : settled
    },
    [settle],
  )

  const updateProfile = useCallback(
    async (input: ProfileInput, avatarFile?: File | null): Promise<MoveResult> => {
      let avatarId: string | undefined
      if (avatarFile) {
        const upload = await api.upload(avatarFile, stateRef.current.sessionUserId)
        if (!upload.ok || !upload.file) {
          const message = upload.error ?? 'Could not upload that profile photo.'
          notify(message)
          return { ok: false, error: message }
        }
        avatarId = upload.file.id
      }
      const result = await api.updateProfile({ ...input, avatarId })
      return settle(result, 'Could not update your profile.')
    },
    [notify, settle],
  )

  const updateRoomProfile = useCallback(
    async (
      roomId: string,
      input: RoomProfileInput,
      iconFile?: File | null,
    ): Promise<MoveResult> => {
      let iconId: string | undefined
      if (iconFile) {
        const upload = await api.upload(iconFile, stateRef.current.sessionUserId)
        if (!upload.ok || !upload.file) {
          const message = upload.error ?? 'Could not upload that group icon.'
          notify(message)
          return { ok: false, error: message }
        }
        iconId = upload.file.id
      }
      const result = await api.updateRoomProfile(roomId, { ...input, iconId })
      return settle(result, 'Could not update the group details.')
    },
    [notify, settle],
  )

  const addMyTask = useCallback(
    async (input: {
      title: string
      description: string
      color: PersonalTaskColor
      due?: string | null
      attachment?: File | null
    }): Promise<MoveResult> => {
      let attachmentFileId: string | undefined
      if (input.attachment) {
        const upload = await api.upload(input.attachment, stateRef.current.sessionUserId)
        if (!upload.ok || !upload.file) {
          const message = upload.error ?? 'Could not upload the attachment.'
          notify(message)
          return { ok: false, error: message }
        }
        attachmentFileId = upload.file.id
      }
      const result = await api.addMyTask({
        title: input.title,
        description: input.description,
        color: input.color,
        due: input.due,
        attachmentFileId,
      })
      return settle(result, 'Could not add the task.')
    },
    [notify, settle],
  )

  const updateMyTask = useCallback(
    async (
      taskId: string,
      patch: { title?: string; due?: string | null; done?: boolean },
    ): Promise<MoveResult> => {
      const result = await api.updateMyTask(taskId, patch)
      return settle(result, 'Could not update the task.')
    },
    [settle],
  )

  const deleteMyTask = useCallback(
    async (taskId: string): Promise<MoveResult> => {
      const result = await api.deleteMyTask(taskId)
      return settle(result, 'Could not delete the task.')
    },
    [settle],
  )

  const joinRoom = useCallback(
    async (code: string): Promise<RoomResult> => {
      const result = await api.joinRoom(code)
      const settled = settle(result, 'Could not join the room.')
      return settled.ok ? { ok: true, roomId: result.roomId } : settled
    },
    [settle],
  )

  const removeRoom = useCallback(
    async (roomId: string) => {
      const result = await api.removeRoom(roomId)
      settle(result, 'Could not leave the room.')
    },
    [settle],
  )

  const removeMember = useCallback(
    async (
      roomId: string,
      memberId: string,
      options: { taskAction: 'delete' | 'reassign' },
    ): Promise<MoveResult> => {
      const result = await api.removeMember(roomId, memberId, options)
      return settle(result, 'Could not remove that member.')
    },
    [settle],
  )

  const addTask = useCallback(
    async (roomId: string, input: AddTaskInput): Promise<MoveResult> => {
      let attachmentFileId: string | undefined
      if (input.attachment) {
        const upload = await api.upload(input.attachment, stateRef.current.sessionUserId)
        if (!upload.ok || !upload.file) {
          const message = upload.error ?? 'Could not upload the attachment.'
          notify(message)
          return { ok: false, error: message }
        }
        attachmentFileId = upload.file.id
      }

      const result = await api.addTask(roomId, {
        title: input.title,
        description: input.description,
        category: input.category,
        priority: input.priority,
        points: input.points,
        assignees: input.assignees,
        due: input.due,
        attachmentFileId,
      })
      return settle(result, 'Could not add the task.')
    },
    [notify, settle],
  )

  const sendChatMessage = useCallback(
    async (roomId: string, body: string, attachmentId?: string | null): Promise<MoveResult> => {
      const result = await api.sendChatMessage(roomId, body, attachmentId)
      return settle(result, 'Could not send the message.')
    },
    [settle],
  )

  const sendDirectMessage = useCallback(
    async (memberId: string, body: string, attachmentId?: string | null): Promise<MoveResult> => {
      const result = await api.sendDirectMessage(memberId, body, attachmentId)
      return settle(result, 'Could not send the message.')
    },
    [settle],
  )

  const addTasks = useCallback(
    async (
      roomId: string,
      inputs: AddTaskInput[],
    ): Promise<{ ok: boolean; added: number; error?: string }> => {
      let added = 0
      for (const input of inputs) {
        const result = await api.addTask(roomId, {
          title: input.title,
          description: input.description,
          category: input.category,
          priority: input.priority,
          points: input.points,
          assignees: input.assignees,
          due: input.due,
        })
        if (result.state) setState(result.state)
        if (!result.ok) {
          const message = result.error ?? 'Some AI tasks could not be added.'
          notify(`Added ${added} of ${inputs.length} tasks. ${message}`)
          return { ok: false, added, error: message }
        }
        added += 1
      }
      notify(`${added} AI task${added === 1 ? '' : 's'} added to To-do`)
      return { ok: true, added }
    },
    [notify],
  )

  const updateTask = useCallback(
    async (taskId: string, patch: TaskPatch): Promise<MoveResult> => {
      const result = await api.updateTask(taskId, patch)
      return settle(result, 'Could not update the task.')
    },
    [settle],
  )

  const moveTask = useCallback(
    async (_roomId: string, taskId: string, direction: -1 | 1): Promise<MoveResult> => {
      const result = await api.moveTask(taskId, direction)
      return settle(result, 'Could not move the task.')
    },
    [settle],
  )

  const moveTaskTo = useCallback(
    async (taskId: string, status: Status): Promise<MoveResult> => {
      const result = await api.setTaskStatus(taskId, status)
      return settle(result, 'Could not move the task.')
    },
    [settle],
  )

  const deleteTasks = useCallback(
    async (
      taskIds: string[],
    ): Promise<{ ok: boolean; deleted: number; error?: string }> => {
      const restored: UndoState['taskIds'] = []
      let deleted = 0
      let error = ''

      for (const taskId of taskIds) {
        const result = await api.deleteTask(taskId)
        if (result.state) setState(result.state)
        if (result.ok && result.undo) {
          deleted += 1
          restored.push(result.undo.taskId)
        } else if (!result.ok) {
          error = result.error ?? 'Some tasks could not be deleted.'
        }
      }

      if (restored.length) {
        offerUndo({
          taskIds: restored,
          label: `${restored.length} task${restored.length === 1 ? '' : 's'}`,
        })
        notify(`${restored.length} task${restored.length === 1 ? '' : 's'} deleted`)
      } else if (error) {
        notify(error)
      }

      return { ok: restored.length > 0, deleted, error: error || undefined }
    },
    [notify, offerUndo],
  )

  const importTasks = useCallback(
    async (roomId: string, tasks: RoomBackupTask[]): Promise<MoveResult> => {
      const result = await api.importRoom(roomId, tasks)
      return settle(result, 'Could not import the backup.')
    },
    [settle],
  )

  const resetRoom = useCallback(
    async (roomId: string): Promise<MoveResult> => {
      const result = await api.resetRoom(roomId)
      return settle(result, 'Could not reset the room.')
    },
    [settle],
  )

  const submitWork = useCallback(
    async (_roomId: string, taskId: string, file: File): Promise<MoveResult> => {
      const result = await api.submitWork(taskId, file, stateRef.current.sessionUserId)
      return settle(result, 'Could not attach the file.')
    },
    [settle],
  )

  const submitForApproval = useCallback(
    async (_roomId: string, taskId: string): Promise<MoveResult> => {
      const result = await api.submitForApproval(taskId)
      return settle(result, 'Could not submit the task.')
    },
    [settle],
  )

  const requestRevision = useCallback(
    async (_roomId: string, taskId: string, note: string): Promise<MoveResult> => {
      const result = await api.requestRevision(taskId, note)
      return settle(result, 'Could not request a revision.')
    },
    [settle],
  )

  const deleteTask = useCallback(
    async (_roomId: string, taskId: string): Promise<MoveResult> => {
      const result = await api.deleteTask(taskId)
      const settled = settle(result, 'Could not delete the task.')
      if (settled.ok && result.undo) {
        offerUndo({
          taskIds: [result.undo.taskId],
          label: result.undo.title,
        })
      }
      return settled
    },
    [offerUndo, settle],
  )

  const undoDelete = useCallback(async () => {
    if (!undo) return
    const taskIds = undo.taskIds
    setUndo(null)
    if (undoTimer.current) window.clearTimeout(undoTimer.current)

    let restored = 0
    let failure = ''
    for (const taskId of taskIds) {
      const result = await api.restoreTask(taskId)
      if (result.state) setState(result.state)
      if (result.ok) restored += 1
      else failure = result.error ?? 'The task could not be restored.'
    }
    if (restored) notify(`${restored} task${restored === 1 ? '' : 's'} restored`)
    if (failure) notify(failure)
  }, [notify, undo])

  const addComment = useCallback(
    async (taskId: string, body: string): Promise<MoveResult> => {
      const result = await api.addComment(taskId, body)
      return settle(result, 'Could not post the comment.')
    },
    [settle],
  )

  const deleteComment = useCallback(
    async (commentId: string): Promise<MoveResult> => {
      const result = await api.deleteComment(commentId)
      return settle(result, 'Could not delete the comment.')
    },
    [settle],
  )

  const deleteSubmission = useCallback(
    async (taskId: string, submissionId: string): Promise<MoveResult> => {
      const result = await api.deleteSubmission(taskId, submissionId)
      return settle(result, 'Could not remove the file.')
    },
    [settle],
  )

  const markRead = useCallback(
    async (ids: string[]) => {
      if (!ids.length) return
      const result = await api.markNotificationsRead(ids)
      if (result.state) setState(result.state)
    },
    [],
  )

  const markAllRead = useCallback(async () => {
    const result = await api.markNotificationsRead()
    if (result.state) setState(result.state)
  }, [])

  const value: StoreValue = {
    state,
    currentUser,
    toast,
    onlineIds,
    undo,
    notify,
    signIn,
    signUp,
    signOut,
    requestReset,
    confirmReset,
    createRoom,
    updateProfile,
    updateRoomProfile,
    addMyTask,
    updateMyTask,
    deleteMyTask,
    joinRoom,
    removeRoom,
    removeMember,
    addTask,
    sendChatMessage,
    sendDirectMessage,
    addTasks,
    updateTask,
    moveTask,
    moveTaskTo,
    deleteTasks,
    importTasks,
    resetRoom,
    submitWork,
    submitForApproval,
    requestRevision,
    deleteTask,
    undoDelete,
    addComment,
    deleteComment,
    deleteSubmission,
    markRead,
    markAllRead,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
