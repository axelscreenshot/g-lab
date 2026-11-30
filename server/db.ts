import { Database, type SQLQueryBindings } from 'bun:sqlite'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Pool } from '@neondatabase/serverless'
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
const DATABASE_URL = process.env.DATABASE_URL
if (!DATABASE_URL) mkdirSync(UPLOAD_DIR, { recursive: true })

export const db = new Database(DATABASE_URL ? ':memory:' : join(DATA_DIR, 'glab.sqlite'), {
  create: true,
})

if (!DATABASE_URL) {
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
    blob_path TEXT,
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
  const fileColumns = db.prepare('PRAGMA table_info(files)').all() as { name: string }[]
  if (!fileColumns.some((column) => column.name === 'blob_path')) {
    db.exec('ALTER TABLE files ADD COLUMN blob_path TEXT')
  }
}

const postgres = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL }) : null
export const usesNeonDatabase = postgres !== null
type QueryExecutor = {
  query: (statement: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>
  release?: () => void
}
const postgresTransaction = new AsyncLocalStorage<QueryExecutor>()
const sqliteTransaction = new AsyncLocalStorage<boolean>()
let sqliteQueue: Promise<void> = Promise.resolve()

const POSTGRES_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY, value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, initials TEXT NOT NULL, color TEXT NOT NULL,
    role TEXT NOT NULL, position BIGSERIAL
  )`,
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, member_id TEXT NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
    email TEXT NOT NULL, username TEXT NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_lower_idx ON accounts (lower(email))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS accounts_username_lower_idx ON accounts (lower(username))`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reset_codes (
    member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
    code TEXT NOT NULL, expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
    tone TEXT NOT NULL, deadline TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES members(id),
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS room_members (
    room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    position BIGSERIAL, PRIMARY KEY (room_id, member_id)
  )`,
  `CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, size BIGINT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES members(id), room_id TEXT REFERENCES rooms(id) ON DELETE CASCADE,
    blob_path TEXT, created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT, category TEXT NOT NULL, priority TEXT NOT NULL,
    assignees TEXT NOT NULL, due TEXT NOT NULL, points INTEGER NOT NULL, status TEXT NOT NULL,
    completed_at TEXT, created_at TEXT NOT NULL, revision TEXT,
    attachment_id TEXT REFERENCES files(id) ON DELETE SET NULL, deleted_at TEXT,
    position BIGSERIAL
  )`,
  `CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id), file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES members(id),
    room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL, action TEXT NOT NULL,
    detail TEXT NOT NULL, at TEXT NOT NULL, tone TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS revisions (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    note TEXT NOT NULL, by TEXT NOT NULL REFERENCES members(id), at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    member_id TEXT NOT NULL REFERENCES members(id), body TEXT NOT NULL, at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    room_id TEXT REFERENCES rooms(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE, at TEXT NOT NULL, read_at TEXT
  )`,
]

export async function initializeDatabase(): Promise<void> {
  if (!postgres) return
  for (const statement of POSTGRES_SCHEMA) {
    await postgres.query(statement)
  }
  await postgres.query('ALTER TABLE files ADD COLUMN IF NOT EXISTS blob_path TEXT')
  await postgres.query('CREATE UNIQUE INDEX IF NOT EXISTS rooms_code_upper_idx ON rooms (upper(code))')
}

function postgresStatement(statement: string): string {
  let index = 0
  let result = ''
  let quote: "'" | '"' | null = null
  for (const character of statement) {
    if (quote) {
      result += character
      if (character === quote) quote = null
    } else if (character === "'" || character === '"') {
      quote = character
      result += character
    } else if (character === '?') {
      index += 1
      result += `$${index}`
    } else {
      result += character
    }
  }
  return result.replace(/\bAS\s+([a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*)\b/g, 'AS "$1"')
}

async function acquireSqliteQueue(): Promise<() => void> {
  let release = () => {}
  const previous = sqliteQueue
  sqliteQueue = new Promise<void>((resolve) => {
    release = resolve
  })
  await previous
  return release
}

async function postgresQuery(statement: string, values: unknown[] = []) {
  const executor = postgresTransaction.getStore() ?? postgres
  if (!executor) throw new Error('PostgreSQL is not configured.')
  return executor.query(postgresStatement(statement), values)
}

export async function dbAll<T>(
  statement: string,
  ...values: SQLQueryBindings[]
): Promise<T[]> {
  if (postgres) return (await postgresQuery(statement, values)).rows as T[]
  const query = () => db.prepare(statement).all(...values) as T[]
  if (sqliteTransaction.getStore()) return query()
  const release = await acquireSqliteQueue()
  try {
    return query()
  } finally {
    release()
  }
}

export async function dbGet<T>(
  statement: string,
  ...values: SQLQueryBindings[]
): Promise<T | null> {
  if (postgres) {
    const result = await postgresQuery(statement, values)
    return (result.rows[0] as T | undefined) ?? null
  }
  const query = () => (db.prepare(statement).get(...values) as T | undefined) ?? null
  if (sqliteTransaction.getStore()) return query()
  const release = await acquireSqliteQueue()
  try {
    return query()
  } finally {
    release()
  }
}

export async function dbRun(
  statement: string,
  ...values: SQLQueryBindings[]
): Promise<void> {
  if (postgres) {
    await postgresQuery(statement, values)
    return
  }
  const query = () => {
    db.prepare(statement).run(...values)
  }
  if (sqliteTransaction.getStore()) {
    query()
    return
  }
  const release = await acquireSqliteQueue()
  try {
    query()
  } finally {
    release()
  }
}

export async function dbTransaction<T>(work: () => Promise<T>): Promise<T> {
  if (postgres) {
    const nested = postgresTransaction.getStore()
    if (nested) return work()
    const client = await postgres.connect()
    try {
      await client.query('BEGIN')
      return await postgresTransaction.run(client, async () => {
        try {
          const result = await work()
          await client.query('COMMIT')
          return result
        } catch (error) {
          await client.query('ROLLBACK')
          throw error
        }
      })
    } finally {
      client.release()
    }
  }

  const release = await acquireSqliteQueue()
  db.exec('BEGIN')
  try {
    const result = await sqliteTransaction.run(true, work)
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  } finally {
    release()
  }
}

export async function getVersion(): Promise<number> {
  const row = await dbGet<{ value: string }>("SELECT value FROM meta WHERE key = 'version'")
  return row ? Number(row.value) : 0
}

let versionListener: ((version: number) => void) | null = null

/** The HTTP layer subscribes once so every write pushes a realtime update. */
export function onVersionChange(listener: (version: number) => void): void {
  versionListener = listener
}

export async function bumpVersion(): Promise<number> {
  const next = (await getVersion()) + 1
  await dbRun(
    "INSERT INTO meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    String(next),
  )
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
  blob_path: string | null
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
    size: Number(file.size),
    url: `/api/files/${file.id}`,
  }
}

async function fileById(id: string | null): Promise<FileRow | null> {
  if (!id) return null
  return dbGet<FileRow>(
    'SELECT id, name, type, size, owner_id, room_id, blob_path FROM files WHERE id = ?',
    id,
  )
}

async function submissionsFor(taskId: string): Promise<TaskSubmission[]> {
  const rows = await dbAll<SubmissionRow>(
    `SELECT s.id, s.member_id, s.at, s.file_id, f.name, f.type, f.size
     FROM submissions s JOIN files f ON f.id = s.file_id
     WHERE s.task_id = ? ORDER BY s.at`,
    taskId,
  )

  return rows.map((row) => ({
    id: row.id,
    memberId: row.member_id,
    name: row.name,
    type: row.type,
    size: Number(row.size),
    at: row.at,
    url: `/api/files/${row.file_id}`,
  }))
}

async function revisionsFor(taskId: string): Promise<TaskRevision[]> {
  return dbAll<TaskRevision>(
    'SELECT id, note, by, at FROM revisions WHERE task_id = ? ORDER BY at DESC',
    taskId,
  )
}

async function commentsFor(taskId: string): Promise<TaskComment[]> {
  const rows = await dbAll<{ id: string; member_id: string; body: string; at: string }>(
    'SELECT id, member_id, body, at FROM comments WHERE task_id = ? ORDER BY at',
    taskId,
  )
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

async function taskFromRow(row: TaskRow): Promise<Task> {
  let assignees: string[] = []
  try {
    assignees = JSON.parse(row.assignees) as string[]
  } catch {
    assignees = []
  }
  const [attachment, submissions, revisions, comments] = await Promise.all([
    fileById(row.attachment_id),
    submissionsFor(row.id),
    revisionsFor(row.id),
    commentsFor(row.id),
  ])
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    attachment: toAttachment(attachment),
    submissions,
    category: row.category,
    priority: row.priority,
    assignees,
    due: row.due,
    points: row.points,
    status: row.status,
    completedAt: row.completed_at ?? undefined,
    createdAt: row.created_at,
    revision: parseRevision(row.revision),
    revisions,
    comments,
  }
}

export async function roomTasks(roomId: string): Promise<Task[]> {
  const order = postgres ? 'position' : 'rowid'
  const rows = await dbAll<TaskRow>(
    `SELECT * FROM tasks WHERE room_id = ? AND deleted_at IS NULL ORDER BY ${order}`,
    roomId,
  )
  return Promise.all(rows.map(taskFromRow))
}

export function roomById(roomId: string): Promise<RoomRow | null> {
  return dbGet<RoomRow>('SELECT * FROM rooms WHERE id = ?', roomId)
}

export async function isRoomMember(roomId: string, memberId: string): Promise<boolean> {
  return Boolean(
    await dbGet('SELECT 1 FROM room_members WHERE room_id = ? AND member_id = ?', roomId, memberId),
  )
}

async function roomFromRow(row: RoomRow): Promise<Room> {
  const order = postgres ? 'position' : 'rowid'
  const [members, tasks] = await Promise.all([
    dbAll<{ member_id: string }>(
      `SELECT member_id FROM room_members WHERE room_id = ? ORDER BY ${order}`,
      row.id,
    ),
    roomTasks(row.id),
  ])
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    code: row.code,
    tone: row.tone,
    deadline: row.deadline,
    ownerId: row.owner_id,
    memberIds: members.map((entry) => entry.member_id),
    tasks,
    createdAt: row.created_at,
  }
}

export async function userRooms(memberId: string): Promise<Room[]> {
  const rows = await dbAll<RoomRow>(
    `SELECT r.* FROM rooms r
     JOIN room_members rm ON rm.room_id = r.id
     WHERE rm.member_id = ?
     ORDER BY rm.${postgres ? 'position' : 'rowid'}`,
    memberId,
  )
  return Promise.all(rows.map(roomFromRow))
}

export function directoryMembers(): Promise<Member[]> {
  return dbAll<Member>(
    `SELECT id, name, initials, color, role FROM members ORDER BY ${postgres ? 'position' : 'rowid'}`,
  )
}

function localToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`
}

async function eventNotifications(memberId: string): Promise<Notification[]> {
  const rows = await dbAll<Omit<Notification, 'read'> & { readAt: string | null }>(
    `SELECT id, kind, title, body, at, room_id AS roomId, task_id AS taskId, read_at AS readAt
     FROM notifications WHERE member_id = ? ORDER BY at DESC LIMIT 60`,
    memberId,
  )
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
export async function buildState(memberId: string | null): Promise<AppState> {
  const [version, members] = await Promise.all([getVersion(), directoryMembers()])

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

  const [accounts, logs, rooms, storedNotifications] = await Promise.all([
    dbAll<AppState['accounts'][number]>(
      'SELECT id, member_id AS memberId, email, username FROM accounts WHERE member_id = ?',
      memberId,
    ),
    dbAll<LogEntry>(
      `SELECT id, user_id AS userId, room_id AS roomId, action, detail, at, tone
       FROM logs WHERE user_id = ? ORDER BY at DESC LIMIT 200`,
      memberId,
    ),
    userRooms(memberId),
    eventNotifications(memberId),
  ])
  const notifications = [...reminderNotifications(memberId, rooms), ...storedNotifications]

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
