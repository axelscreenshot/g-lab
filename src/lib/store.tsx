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
  AppState,
  Category,
  LogEntry,
  Member,
  Priority,
  Room,
  Task,
  TaskAttachment,
  Tone,
} from '../types'
import { hashPassword } from './seed'
import { addDays } from './date'
import { makeInitials, nextAvatarColor } from './selectors'
import { generateRoomCode } from './code'
import { saveState } from './persist'

function uid(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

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
  code?: string
}

interface AddTaskInput {
  title: string
  description?: string
  category: Category
  priority: Priority
  points: number
  assignees?: string[]
  due?: string
  attachment?: TaskAttachment
}

interface JoinResult {
  ok: boolean
  error?: string
  roomId?: string
}

interface StoreValue {
  state: AppState
  currentUser: Member | null
  toast: string
  notify: (message: string) => void
  signIn: (identifier: string, password: string) => Promise<AuthResult>
  signUp: (input: SignUpInput) => Promise<AuthResult>
  signOut: () => void
  resetPassword: (identifier: string, password: string) => Promise<AuthResult>
  createRoom: (input: CreateRoomInput) => { ok: boolean; error?: string; roomId?: string }
  joinRoom: (code: string) => JoinResult
  removeRoom: (roomId: string) => void
  addTask: (roomId: string, input: AddTaskInput) => void
  toggleTask: (roomId: string, taskId: string) => void
  moveTask: (roomId: string, taskId: string, direction: -1 | 1) => void
  deleteTask: (roomId: string, taskId: string) => void
}

const StoreContext = createContext<StoreValue | null>(null)

const TONES: Tone[] = ['teal', 'emerald', 'amber', 'sky', 'rose']

const STATUS_ORDER: Task['status'][] = ['todo', 'progress', 'done']

export function StoreProvider({
  initialState,
  children,
}: {
  initialState: AppState
  children: ReactNode
}) {
  const [state, setState] = useState<AppState>(initialState)
  const [toast, setToast] = useState('')
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    saveState(state)
  }, [state])

  const notify = useCallback((message: string) => {
    setToast(message)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 2400)
  }, [])

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [])

  const currentUser = state.members.find((m) => m.id === state.sessionUserId) ?? null

  const pushLog = useCallback(
    (entry: Omit<LogEntry, 'id' | 'at' | 'userId'>, userIdOverride?: string) => {
      setState((prev) => {
        const userId = userIdOverride ?? prev.sessionUserId
        if (!userId) return prev
        return {
          ...prev,
          logs: [
            {
              ...entry,
              id: uid('log'),
              userId,
              at: new Date().toISOString(),
            },
            ...prev.logs,
          ],
        }
      })
    },
    [],
  )

  const signIn = useCallback(
    async (identifier: string, password: string): Promise<AuthResult> => {
      const value = identifier.trim().toLowerCase()
      if (!value) return { ok: false, error: 'Enter your email or username.' }
      if (!password) return { ok: false, error: 'Enter your password.' }

      const account = state.accounts.find(
        (a) => a.email.toLowerCase() === value || a.username.toLowerCase() === value,
      )
      if (!account) return { ok: false, error: 'We could not find that account.' }

      const hash = await hashPassword(password)
      if (hash !== account.passwordHash) {
        return { ok: false, error: 'Incorrect password. Please try again.' }
      }

      setState((prev) => ({ ...prev, sessionUserId: account.memberId }))
      const member = state.members.find((m) => m.id === account.memberId)
      notify(`Welcome back, ${member?.name ?? 'there'}!`)
      return { ok: true }
    },
    [notify, state.accounts, state.members],
  )

  const signUp = useCallback(
    async (input: SignUpInput): Promise<AuthResult> => {
      const name = input.name.trim()
      const email = input.email.trim().toLowerCase()
      const username = input.username.trim().toLowerCase()
      const password = input.password

      if (name.length < 2) return { ok: false, error: 'Enter your full name.' }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { ok: false, error: 'Enter a valid email address.' }
      }
      if (username.length < 3) {
        return { ok: false, error: 'Username needs at least 3 characters.' }
      }
      if (!/^[a-z0-9._-]+$/.test(username)) {
        return { ok: false, error: 'Use letters, numbers, dots, dashes or underscores.' }
      }
      if (password.length < 6) {
        return { ok: false, error: 'Password needs at least 6 characters.' }
      }
      if (
        state.accounts.some(
          (a) => a.email.toLowerCase() === email || a.username.toLowerCase() === username,
        )
      ) {
        return { ok: false, error: 'That email or username is already registered.' }
      }

      const passwordHash = await hashPassword(password)
      const memberId = uid('member')
      const member: Member = {
        id: memberId,
        name,
        initials: makeInitials(name),
        color: nextAvatarColor(state.members),
        role: 'Member',
      }

      setState((prev) => ({
        ...prev,
        members: [...prev.members, member],
        accounts: [
          ...prev.accounts,
          { id: uid('acc'), memberId, email, username, passwordHash },
        ],
        sessionUserId: memberId,
      }))
      notify('Account created — welcome to G-Lab!')
      return { ok: true }
    },
    [notify, state.accounts, state.members],
  )

  const signOut = useCallback(() => {
    setState((prev) => ({ ...prev, sessionUserId: null }))
  }, [])

  const resetPassword = useCallback(
    async (identifier: string, password: string): Promise<AuthResult> => {
      const value = identifier.trim().toLowerCase()
      const account = state.accounts.find(
        (a) => a.email.toLowerCase() === value || a.username.toLowerCase() === value,
      )
      if (!account) return { ok: false, error: 'No account matches that email or username.' }
      if (password.length < 6) {
        return { ok: false, error: 'Password needs at least 6 characters.' }
      }
      const passwordHash = await hashPassword(password)
      setState((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === account.id ? { ...a, passwordHash } : a,
        ),
      }))
      notify('Password updated — you can sign in now.')
      return { ok: true }
    },
    [notify, state.accounts],
  )

  const createRoom = useCallback(
    (input: CreateRoomInput) => {
      const title = input.title.trim()
      if (!title) return { ok: false, error: 'Give your project a title.' }
      if (!state.sessionUserId) return { ok: false, error: 'Sign in first.' }
      if (state.rooms.filter((r) => r.memberIds.includes(state.sessionUserId!)).length >= 12) {
        return { ok: false, error: 'You have reached the room limit (12).' }
      }

      const requestedCode = input.code?.trim().toUpperCase()
      const code =
        requestedCode && !state.rooms.some((r) => r.code.toUpperCase() === requestedCode)
          ? requestedCode
          : generateRoomCode(state.rooms.map((r) => r.code))
      const room: Room = {
        id: uid('room'),
        title,
        description: input.description.trim() || 'No description yet.',
        code,
        tone: TONES[state.rooms.length % TONES.length],
        deadline: addDays(14),
        ownerId: state.sessionUserId,
        memberIds: [state.sessionUserId],
        tasks: [],
        createdAt: new Date().toISOString(),
      }

      setState((prev) => ({ ...prev, rooms: [room, ...prev.rooms] }))
      pushLog({
        roomId: room.id,
        action: `Created ${room.title}`,
        detail: `Opened a new project room with code ${code}.`,
        tone: 'comment',
      })
      notify('Project room created!')
      return { ok: true, roomId: room.id }
    },
    [notify, pushLog, state.rooms, state.sessionUserId],
  )

  const joinRoom = useCallback(
    (rawCode: string): JoinResult => {
      const code = rawCode.trim().toUpperCase()
      if (!code) return { ok: false, error: 'Enter a room code.' }
      if (!state.sessionUserId) return { ok: false, error: 'Sign in first.' }

      const room = state.rooms.find((r) => r.code.toUpperCase() === code)
      if (!room) return { ok: false, error: 'No room matches that code.' }

      if (room.memberIds.includes(state.sessionUserId)) {
        return { ok: true, roomId: room.id }
      }

      setState((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.id === room.id ? { ...r, memberIds: [...r.memberIds, state.sessionUserId!] } : r,
        ),
      }))
      pushLog({
        roomId: room.id,
        action: `Joined ${room.title}`,
        detail: `Entered the workspace with code ${room.code}.`,
        tone: 'comment',
      })
      notify(`Joined ${room.title}`)
      return { ok: true, roomId: room.id }
    },
    [notify, pushLog, state.rooms, state.sessionUserId],
  )

  const removeRoom = useCallback(
    (roomId: string) => {
      const room = state.rooms.find((r) => r.id === roomId)
      if (!room || !state.sessionUserId) return

      if (room.ownerId === state.sessionUserId) {
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.filter((r) => r.id !== roomId),
        }))
        notify(`${room.title} deleted`)
      } else {
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.map((r) =>
            r.id === roomId
              ? { ...r, memberIds: r.memberIds.filter((id) => id !== state.sessionUserId) }
              : r,
          ),
        }))
        notify(`Left ${room.title}`)
      }
    },
    [notify, state.rooms, state.sessionUserId],
  )

  const updateRoom = useCallback((roomId: string, updater: (room: Room) => Room) => {
    setState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => (r.id === roomId ? updater(r) : r)),
    }))
  }, [])

  const addTask = useCallback(
    (roomId: string, input: AddTaskInput) => {
      const title = input.title.trim()
      if (!title || !state.sessionUserId) return
      const room = state.rooms.find((r) => r.id === roomId)
      const task: Task = {
        id: uid('task'),
        title,
        description: input.description?.trim() || undefined,
        attachment: input.attachment,
        category: input.category,
        priority: input.priority,
        assignees: input.assignees?.length ? input.assignees : [state.sessionUserId],
        due: input.due || addDays(5),
        points: input.points,
        status: 'todo',
        createdAt: new Date().toISOString(),
      }
      updateRoom(roomId, (r) => ({ ...r, tasks: [...r.tasks, task] }))
      pushLog({
        roomId,
        action: `Created ${title}`,
        detail: `Added a new work item to the ${room?.title ?? 'project'} To-do column.`,
        tone: 'comment',
      })
      notify('1 task added to To-do')
    },
    [notify, pushLog, state.rooms, state.sessionUserId, updateRoom],
  )

  const toggleTask = useCallback(
    (roomId: string, taskId: string) => {
      const room = state.rooms.find((r) => r.id === roomId)
      const task = room?.tasks.find((t) => t.id === taskId)
      if (!room || !task) return

      const nowDone = task.status !== 'done'

      updateRoom(roomId, (r) => ({
        ...r,
        tasks: r.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: nowDone ? 'done' : 'todo',
                completedAt: nowDone ? new Date().toISOString() : undefined,
              }
            : t,
        ),
      }))

      pushLog({
        roomId,
        action: nowDone ? `Completed ${task.title}` : `Reopened ${task.title}`,
        detail: nowDone
          ? `Moved the task to Done in ${room.title}.`
          : `Moved the task back to To-do in ${room.title}.`,
        tone: nowDone ? 'done' : 'progress',
      })
      notify(nowDone ? `${task.title} completed` : `${task.title} reopened`)
    },
    [notify, pushLog, state.rooms, updateRoom],
  )

  const moveTask = useCallback(
    (roomId: string, taskId: string, direction: -1 | 1) => {
      const room = state.rooms.find((r) => r.id === roomId)
      const task = room?.tasks.find((t) => t.id === taskId)
      if (!room || !task) return

      const index = STATUS_ORDER.indexOf(task.status)
      const nextIndex = Math.min(STATUS_ORDER.length - 1, Math.max(0, index + direction))
      if (nextIndex === index) return
      const nextStatus = STATUS_ORDER[nextIndex]

      updateRoom(roomId, (r) => ({
        ...r,
        tasks: r.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: nextStatus,
                completedAt: nextStatus === 'done' ? new Date().toISOString() : undefined,
              }
            : t,
        ),
      }))

      const label =
        nextStatus === 'progress' ? 'In progress' : nextStatus === 'done' ? 'Done' : 'To-do'
      pushLog({
        roomId,
        action:
          nextStatus === 'done' ? `Completed ${task.title}` : `Moved ${task.title} to ${label}`,
        detail: `Updated the task status in ${room.title}.`,
        tone: nextStatus === 'done' ? 'done' : 'progress',
      })
      notify(`Moved ${task.title} to ${label}`)
    },
    [notify, pushLog, state.rooms, updateRoom],
  )

  const deleteTask = useCallback(
    (roomId: string, taskId: string) => {
      const room = state.rooms.find((r) => r.id === roomId)
      const task = room?.tasks.find((t) => t.id === taskId)
      if (!room || !task) return

      updateRoom(roomId, (r) => ({ ...r, tasks: r.tasks.filter((t) => t.id !== taskId) }))
      pushLog({
        roomId,
        action: `Deleted ${task.title}`,
        detail: `Removed the task from the ${room.title} board.`,
        tone: 'progress',
      })
      notify(`${task.title} deleted`)
    },
    [notify, pushLog, state.rooms, updateRoom],
  )

  const value: StoreValue = {
    state,
    currentUser,
    toast,
    notify,
    signIn,
    signUp,
    signOut,
    resetPassword,
    createRoom,
    joinRoom,
    removeRoom,
    addTask,
    toggleTask,
    moveTask,
    deleteTask,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
