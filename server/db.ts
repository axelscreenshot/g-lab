import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type {
  AppState,
  Category,
  LogEntry,
  Member,
  Notification,
  Priority,
  Room,
  Status,
  Task,
  TaskAttachment,
  TaskComment,
  TaskRevision,
  TaskSubmission,
  Tone,
} from '../src/types'

// Tests point this at a throwaway folder so they never touch the demo board.
export const DATA_DIR = process.env.GLAB_DATA_DIR
  ? resolve(process.env.GLAB_DATA_DIR)
  : join(import.meta.dir, 'data')
export const UPLOAD_DIR = join(DATA_DIR, 'uploads')
mkdirSync(UPLOAD_DIR, { recursive: true })

export const db = new Database(join(DATA_DIR, 'glab.sqlite'), { create: true })
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

db.exec(`
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    initials TEXT NOT NULL,
    color TEXT NOT NULL,
    role TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reset_codes (
    member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    tone TEXT NOT NULL,
    deadline TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES members(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_members (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    PRIMARY KEY (room_id, member_id)
  );

  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    owner_id TEXT NOT NULL REFERENCES members(id),
    room_id TEXT REFERENCES rooms(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    priority TEXT NOT NULL,
    assignees TEXT NOT NULL,
    due TEXT NOT NULL,
    points INTEGER NOT NULL,
    status TEXT NOT NULL,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    revision TEXT,
    attachment_id TEXT REFERENCES files(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id),
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES members(id),
    room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    at TEXT NOT NULL,
    tone TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS revisions (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    note TEXT NOT NULL,
    by TEXT NOT NULL REFERENCES members(id),
    at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id),
    body TEXT NOT NULL,
    at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    room_id TEXT REFERENCES rooms(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    read_at TEXT
  );
`)

// Existing databases predate soft deletes, which back the task undo window.
const taskColumns = db.prepare('PRAGMA table_info(tasks)').all() as { name: string }[]
if (!taskColumns.some((column) => column.name === 'deleted_at')) {
  db.exec('ALTER TABLE tasks ADD COLUMN deleted_at TEXT')
}

export function getVersion(): number {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'version'").get() as
    | { value: string }
    | null
  return row ? Number(row.value) : 0
}

let versionListener: ((version: number) => void) | null = null

/** The HTTP layer subscribes once so every write pushes a realtime update. */
export function onVersionChange(listener: (version: number) => void): void {
  versionListener = listener
}

export function bumpVersion(): number {
  const next = getVersion() + 1
  db.prepare(
    "INSERT INTO meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(String(next))
  versionListener?.(next)
  return next
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}

interface RoomRow {
  id: string
  title: string
  description: string
  code: string
  tone: Tone
  deadline: string
  owner_id: string
  created_at: string
}

interface TaskRow {
  id: string
  room_id: string
  title: string
  description: string | null
  category: Category
  priority: Priority
  assignees: string
  due: string
  points: number
  status: Status
  completed_at: string | null
  created_at: string
  revision: string | null
  attachment_id: string | null
  deleted_at: string | null
}

interface FileRow {
  id: string
  name: string
  type: string
  size: number
  owner_id: string
  room_id: string | null
}

interface SubmissionRow {
  id: string
  member_id: string
  at: string
  file_id: string
  name: string
  type: string
  size: number
}

function toAttachment(file: FileRow | null): TaskAttachment | undefined {
  if (!file) return undefined
  return {
    id: file.id,
    name: file.name,
    type: file.type,
    size: file.size,
    url: `/api/files/${file.id}`,
  }
}

function fileById(id: string | null): FileRow | null {
  if (!id) return null
  return (db
    .prepare('SELECT id, name, type, size, owner_id, room_id FROM files WHERE id = ?')
    .get(id) as FileRow | null)
}

function submissionsFor(taskId: string): TaskSubmission[] {
  const rows = db
    .prepare(
      `SELECT s.id, s.member_id, s.at, s.file_id, f.name, f.type, f.size
       FROM submissions s JOIN files f ON f.id = s.file_id
       WHERE s.task_id = ? ORDER BY s.at`,
    )
    .all(taskId) as SubmissionRow[]

  return rows.map((row) => ({
    id: row.id,
    memberId: row.member_id,
    name: row.name,
    type: row.type,
    size: row.size,
    at: row.at,
    url: `/api/files/${row.file_id}`,
  }))
}

function revisionsFor(taskId: string): TaskRevision[] {
  return db
    .prepare('SELECT id, note, by, at FROM revisions WHERE task_id = ? ORDER BY at DESC')
    .all(taskId) as TaskRevision[]
}

function commentsFor(taskId: string): TaskComment[] {
  const rows = db
    .prepare('SELECT id, member_id, body, at FROM comments WHERE task_id = ? ORDER BY at')
    .all(taskId) as { id: string; member_id: string; body: string; at: string }[]
  return rows.map((row) => ({
    id: row.id,
    memberId: row.member_id,
    body: row.body,
    at: row.at,
  }))
}

function parseRevision(raw: string | null): TaskRevision | undefined {
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as TaskRevision
  } catch {
    return undefined
  }
}

function taskFromRow(row: TaskRow): Task {
  let assignees: string[] = []
  try {
    assignees = JSON.parse(row.assignees) as string[]
  } catch {
    assignees = []
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    attachment: toAttachment(fileById(row.attachment_id)),
    submissions: submissionsFor(row.id),
    category: row.category,
    priority: row.priority,
    assignees,
    due: row.due,
    points: row.points,
    status: row.status,
    completedAt: row.completed_at ?? undefined,
    createdAt: row.created_at,
    revision: parseRevision(row.revision),
    revisions: revisionsFor(row.id),
    comments: commentsFor(row.id),
  }
}

export function roomTasks(roomId: string): Task[] {
  const rows = db
    .prepare('SELECT * FROM tasks WHERE room_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .all(roomId) as TaskRow[]
  return rows.map(taskFromRow)
}

export function roomById(roomId: string): RoomRow | null {
  return (db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId) as RoomRow | null) ?? null
}

export function isRoomMember(roomId: string, memberId: string): boolean {
  return Boolean(
    db
      .prepare('SELECT 1 FROM room_members WHERE room_id = ? AND member_id = ?')
      .get(roomId, memberId),
  )
}

function roomFromRow(row: RoomRow): Room {
  const memberIds = (
    db
      .prepare('SELECT member_id FROM room_members WHERE room_id = ? ORDER BY rowid')
      .all(row.id) as { member_id: string }[]
  ).map((entry) => entry.member_id)

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    code: row.code,
    tone: row.tone,
    deadline: row.deadline,
    ownerId: row.owner_id,
    memberIds,
    tasks: roomTasks(row.id),
    createdAt: row.created_at,
  }
}

export function userRooms(memberId: string): Room[] {
  const rows = db
    .prepare(
      `SELECT r.* FROM rooms r
       JOIN room_members rm ON rm.room_id = r.id
       WHERE rm.member_id = ?
       ORDER BY r.rowid`,
    )
    .all(memberId) as RoomRow[]
  return rows.map(roomFromRow)
}

export function directoryMembers(): Member[] {
  return db
    .prepare('SELECT id, name, initials, color, role FROM members ORDER BY rowid')
    .all() as Member[]
}

function localToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`
}

function eventNotifications(memberId: string): Notification[] {
  const rows = db
    .prepare(
      `SELECT id, kind, title, body, at, room_id AS roomId, task_id AS taskId, read_at AS readAt
       FROM notifications WHERE member_id = ? ORDER BY at DESC LIMIT 60`,
    )
    .all(memberId) as (Omit<Notification, 'read'> & { readAt: string | null })[]
  return rows.map(({ readAt, ...row }) => ({ ...row, read: Boolean(readAt) }))
}

/**
 * Reminders are derived from the live board, so they always reflect the current
 * approval queue and overdue work instead of a possibly stale stored event.
 */
function reminderNotifications(memberId: string, rooms: Room[]): Notification[] {
  const today = localToday()
  const reminders: Notification[] = []

  for (const room of rooms) {
    for (const task of room.tasks) {
      if (room.ownerId === memberId && task.status === 'approval') {
        reminders.push({
          id: `reminder-approval-${task.id}`,
          kind: 'reminder-approval',
          title: 'Waiting for your approval',
          body: `${task.title} in ${room.title} needs a decision.`,
          at: task.createdAt ?? new Date().toISOString(),
          read: false,
          reminder: true,
          roomId: room.id,
          taskId: task.id,
        })
      }
      if (task.status !== 'done' && task.assignees.includes(memberId) && task.due < today) {
        reminders.push({
          id: `reminder-overdue-${task.id}`,
          kind: 'reminder-overdue',
          title: 'Task overdue',
          body: `${task.title} in ${room.title} was due ${task.due}.`,
          at: `${task.due}T23:59:00.000Z`,
          read: false,
          reminder: true,
          roomId: room.id,
          taskId: task.id,
        })
      }
    }
  }

  return reminders.sort((a, b) => b.at.localeCompare(a.at))
}

/** State is always scoped to the signed-in member so rooms never leak. */
export function buildState(memberId: string | null): AppState {
  const version = getVersion()
  const members = directoryMembers()

  if (!memberId) {
    return {
      version,
      sessionUserId: null,
      members,
      accounts: [],
      rooms: [],
      logs: [],
      notifications: [],
    }
  }

  const accounts = db
    .prepare('SELECT id, member_id AS memberId, email, username FROM accounts WHERE member_id = ?')
    .all(memberId) as AppState['accounts']

  const logs = db
    .prepare(
      `SELECT id, user_id AS userId, room_id AS roomId, action, detail, at, tone
       FROM logs WHERE user_id = ? ORDER BY at DESC LIMIT 200`,
    )
    .all(memberId) as LogEntry[]

  const rooms = userRooms(memberId)
  const notifications = [
    ...reminderNotifications(memberId, rooms),
    ...eventNotifications(memberId),
  ]

  return {
    version,
    sessionUserId: memberId,
    members,
    accounts,
    rooms,
    logs,
    notifications,
  }
}
