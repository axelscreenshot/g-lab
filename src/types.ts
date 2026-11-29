export type Tone = 'teal' | 'emerald' | 'amber' | 'sky' | 'rose'

export type Category = 'DOCS' | 'CODE' | 'DESIGN' | 'SLIDES' | 'OTHER'

export type Priority = 'high' | 'med' | 'low'

export type Status = 'todo' | 'progress' | 'done'

export type LogTone = 'done' | 'progress' | 'comment'

export interface Member {
  id: string
  name: string
  initials: string
  color: string
  role: string
}

export interface Account {
  id: string
  memberId: string
  email: string
  username: string
  passwordHash: string
}

export interface TaskAttachment {
  id: string
  name: string
  type: string
  dataUrl?: string
}

export interface Task {
  id: string
  title: string
  description?: string
  attachment?: TaskAttachment
  category: Category
  priority: Priority
  assignees: string[]
  due: string
  points: number
  status: Status
  completedAt?: string
  createdAt?: string
}

export interface Room {
  id: string
  title: string
  description: string
  code: string
  tone: Tone
  deadline: string
  ownerId: string
  memberIds: string[]
  tasks: Task[]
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
  members: Member[]
  accounts: Account[]
  rooms: Room[]
  logs: LogEntry[]
  sessionUserId: string | null
}
