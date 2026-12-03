export type Tone = 'teal' | 'emerald' | 'amber' | 'sky' | 'rose'

export type PersonalTaskColor = 'teal' | 'sky' | 'emerald' | 'amber' | 'rose' | 'violet'

export type Category = 'DOCS' | 'CODE' | 'DESIGN' | 'SLIDES' | 'OTHER'

export type Priority = 'high' | 'med' | 'low'

export type Status = 'todo' | 'progress' | 'approval' | 'done'

export type LogTone = 'done' | 'progress' | 'comment'

export interface Member {
  id: string
  name: string
  initials: string
  color: string
  role: string
  /** Public handle. Kept separate from the editable display name. */
  username?: string
  bio?: string
  avatarUrl?: string
}

/** Public account fields — password hashes never leave the server. */
export interface Account {
  id: string
  memberId: string
  email: string
  username: string
}

export interface TaskAttachment {
  id: string
  name: string
  type: string
  size: number
  url: string
}

export interface TaskSubmission {
  id: string
  memberId: string
  name: string
  type: string
  size: number
  at: string
  url: string
}

export interface TaskRevision {
  id?: string
  note: string
  by: string
  at: string
}

export interface TaskComment {
  id: string
  memberId: string
  body: string
  at: string
}

export type NotificationKind =
  | 'revision'
  | 'approved'
  | 'submitted'
  | 'comment'
  | 'reminder-approval'
  | 'reminder-overdue'

export interface Notification {
  id: string
  kind: NotificationKind
  title: string
  body: string
  at: string
  read: boolean
  /** Pending reminders are derived from the board and never get marked read. */
  reminder?: boolean
  roomId: string | null
  taskId: string | null
}

export interface Task {
  id: string
  title: string
  description?: string
  attachment?: TaskAttachment
  submissions?: TaskSubmission[]
  category: Category
  priority: Priority
  assignees: string[]
  due: string
  points: number
  status: Status
  completedAt?: string
  createdAt?: string
  revision?: TaskRevision
  revisions?: TaskRevision[]
  comments?: TaskComment[]
}

/** A private to-do item that only its owner can see. */
export interface PersonalTask {
  id: string
  title: string
  description?: string
  color: PersonalTaskColor
  attachment?: TaskAttachment
  /** Deadline date (YYYY-MM-DD). Null keeps the task in the backlog. */
  due: string | null
  done: boolean
  createdAt: string
}

export interface ChatMessage {
  id: string
  memberId: string
  body: string
  at: string
  recipientId?: string
  attachment?: TaskAttachment
}

/** A proposed task returned by the server-side Gemini planner. */
export interface AiTaskProposal {
  title: string
  description: string
  category: Category
  priority: Priority
  points: number
  assigneeIds: string[]
  due: string
}

export interface Room {
  id: string
  title: string
  description: string
  icon?: TaskAttachment
  code: string
  tone: Tone
  deadline: string
  ownerId: string
  memberIds: string[]
  tasks: Task[]
  messages?: ChatMessage[]
  createdAt: string
}

export interface LogEntry {
  id: string
  userId: string
  roomId?: string
  action: string
  detail: string
  at: string
  tone: LogTone
}

export interface AppState {
  version: number
  members: Member[]
  accounts: Account[]
  rooms: Room[]
  logs: LogEntry[]
  notifications: Notification[]
  directMessages?: ChatMessage[]
  myTasks?: PersonalTask[]
  sessionUserId: string | null
}

/** Shape shared by every authenticated API mutation. */
export interface ApiResponse {
  ok: boolean
  error?: string
  message?: string
  state?: AppState
  roomId?: string
  devCode?: string
  file?: TaskAttachment
  tasks?: AiTaskProposal[]
  model?: string
  undo?: { taskId: string; title: string; expiresAt: string }
}
