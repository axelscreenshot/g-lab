import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  Category,
  LogTone,
  Notification,
  Priority,
  Status,
  TaskAttachment,
  Tone,
} from '../src/types'
import {
  clearResetCode,
  clearedSessionCookie,
  createResetCode,
  createSession,
  destroySession,
  hashPassword,
  sessionCookie,
  sessionMember,
  updatePassword,
  verifyPassword,
  verifyResetCode,
} from './auth'
import {
  UPLOAD_DIR,
  buildState,
  bumpVersion,
  db,
  isRoomMember,
  newId,
  onVersionChange,
  roomById,
} from './db'
import {
  canComment,
  canDeleteComment,
  canDeleteSubmission,
  canLeaveRoom,
  canSetTaskStatus,
  permissions,
} from './permissions'
import { ensureDemoTeamRoom, seedIfEmpty } from './seed'
import { GeminiPlanError, generateTaskPlan, geminiConfigured } from './gemini'

seedIfEmpty()
ensureDemoTeamRoom()

const PORT = Number(process.env.GLAB_API_PORT ?? 5175)
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const DAY = 86_400_000
const UNDO_WINDOW_MS = 10 * 60 * 1000
const PRESENCE_TTL_MS = 30_000
const STATUS_ORDER: Status[] = ['todo', 'progress', 'approval', 'done']
const STATUS_LABEL: Record<Status, string> = {
  todo: 'To-do',
  progress: 'In progress',
  approval: 'Waiting for approval',
  done: 'Done',
}
const CATEGORIES: Category[] = ['DOCS', 'CODE', 'DESIGN', 'SLIDES', 'OTHER']
const PRIORITIES: Priority[] = ['high', 'med', 'low']
const TONES: Tone[] = ['teal', 'emerald', 'amber', 'sky', 'rose']
const AVATAR_COLORS = [
  'bg-teal-600',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-violet-500',
  'bg-indigo-500',
]
const AI_RATE_LIMIT = 5
const AI_RATE_WINDOW_MS = 60_000
const aiRequestTimes = new Map<string, number[]>()

function allowAiRequest(memberId: string): boolean {
  const now = Date.now()
  const recent = (aiRequestTimes.get(memberId) ?? []).filter(
    (timestamp) => now - timestamp < AI_RATE_WINDOW_MS,
  )
  if (recent.length >= AI_RATE_LIMIT) {
    aiRequestTimes.set(memberId, recent)
    return false
  }
  recent.push(now)
  aiRequestTimes.set(memberId, recent)
  return true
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
  status: Status
  revision: string | null
  attachment_id: string | null
}

interface FileRow {
  id: string
  name: string
  type: string
  size: number
  owner_id: string
  room_id: string | null
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function fail(error: string, status = 400) {
  return json({ ok: false, error }, status)
}

function okState(memberId: string | null, message?: string, extra: Record<string, unknown> = {}) {
  return json({ ok: true, message, state: buildState(memberId), ...extra })
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function num(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function isoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDays(days: number): string {
  return isoDate(new Date(Date.now() + days * DAY))
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'GL'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

function nextAvatarColor(): string {
  const used = new Set(
    (db.prepare('SELECT color FROM members').all() as { color: string }[]).map((row) => row.color),
  )
  return AVATAR_COLORS.find((color) => !used.has(color)) ?? AVATAR_COLORS[0]
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generateRoomCode(): string {
  const existing = new Set(
    (db.prepare('SELECT code FROM rooms').all() as { code: string }[]).map((row) =>
      row.code.toUpperCase(),
    ),
  )
  for (let attempt = 0; attempt < 60; attempt += 1) {
    let code = 'GLAB-'
    for (let i = 0; i < 4; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
    }
    if (!existing.has(code)) return code
  }
  return `GLAB-${Date.now().toString(36).slice(-4).toUpperCase()}`
}

function addLog(
  memberId: string,
  roomId: string | null,
  action: string,
  detail: string,
  tone: LogTone,
) {
  db.prepare(
    'INSERT INTO logs (id, user_id, room_id, action, detail, at, tone) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(newId('log'), memberId, roomId, action, detail, new Date().toISOString(), tone)
}

function memberRoom(roomId: string, memberId: string): RoomRow | null {
  const room = roomById(roomId)
  if (!room || !isRoomMember(roomId, memberId)) return null
  return room
}

function taskById(taskId: string): TaskRow | null {
  return (
    (db
      .prepare(
        'SELECT id, room_id, title, status, revision, attachment_id FROM tasks WHERE id = ? AND deleted_at IS NULL',
      )
      .get(taskId) as TaskRow | null) ?? null
  )
}

function taskAssignees(taskId: string): string[] {
  const row = db.prepare('SELECT assignees FROM tasks WHERE id = ?').get(taskId) as
    | { assignees: string }
    | null
  if (!row) return []
  try {
    return JSON.parse(row.assignees) as string[]
  } catch {
    return []
  }
}

function memberName(memberId: string): string {
  const row = db.prepare('SELECT name FROM members WHERE id = ?').get(memberId) as
    | { name: string }
    | null
  return row?.name ?? 'A teammate'
}

function fileById(fileId: string | null): FileRow | null {
  if (!fileId) return null
  return (
    (db
      .prepare('SELECT id, name, type, size, owner_id, room_id FROM files WHERE id = ?')
      .get(fileId) as FileRow | null) ?? null
  )
}

function taskSubmissions(taskId: string): { id: string; file_id: string }[] {
  return db
    .prepare('SELECT id, file_id FROM submissions WHERE task_id = ?')
    .all(taskId) as { id: string; file_id: string }[]
}

async function deleteStoredFiles(fileIds: string[]) {
  for (const id of fileIds) {
    db.prepare('DELETE FROM files WHERE id = ?').run(id)
    await unlink(join(UPLOAD_DIR, id)).catch(() => {})
  }
}

/* ------------------------------------------------- notifications + realtime */

interface NotifyInput {
  kind: Notification['kind']
  title: string
  body: string
  roomId: string | null
  taskId: string | null
  at?: string
}

function notifyMember(memberId: string, input: NotifyInput) {
  db.prepare(
    `INSERT INTO notifications (id, member_id, kind, title, body, room_id, task_id, at, read_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    newId('notif'),
    memberId,
    input.kind,
    input.title,
    input.body,
    input.roomId,
    input.taskId,
    input.at ?? new Date().toISOString(),
  )
}

function notifyAssignees(
  taskId: string,
  excludeMemberId: string | null,
  input: Omit<NotifyInput, 'taskId'>,
) {
  for (const assignee of taskAssignees(taskId)) {
    if (assignee !== excludeMemberId) notifyMember(assignee, { ...input, taskId })
  }
}

function notifyLeader(
  room: RoomRow,
  excludeMemberId: string | null,
  input: Omit<NotifyInput, 'roomId' | 'taskId'> & { taskId: string },
) {
  if (room.owner_id !== excludeMemberId) {
    notifyMember(room.owner_id, { ...input, roomId: room.id })
  }
}

type EventClient = {
  controller: ReadableStreamDefaultController<Uint8Array>
  memberId: string
}

const encoder = new TextEncoder()
const eventClients = new Set<EventClient>()
const presence = new Map<string, number>()

function broadcast(event: string, data: unknown) {
  const payload = encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  for (const client of [...eventClients]) {
    try {
      client.controller.enqueue(payload)
    } catch {
      eventClients.delete(client)
    }
  }
}

function onlineMembers(): string[] {
  const now = Date.now()
  return [...presence.entries()]
    .filter(([, seenAt]) => now - seenAt < PRESENCE_TTL_MS)
    .map(([memberId]) => memberId)
}

onVersionChange((version) => broadcast('state', { version }))

setInterval(() => {
  const before = presence.size
  const now = Date.now()
  for (const [memberId, seenAt] of presence) {
    if (now - seenAt >= PRESENCE_TTL_MS) presence.delete(memberId)
  }
  if (presence.size !== before) broadcast('presence', { online: onlineMembers() })
}, 10_000)

function eventStream(request: Request): Response {
  let client: EventClient | null = null
  let heartbeat: ReturnType<typeof setInterval> | null = null

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      client = { controller, memberId: 'anonymous' }
      eventClients.add(client)
      controller.enqueue(
        encoder.encode(`event: hello\ndata: ${JSON.stringify({ online: onlineMembers() })}\n\n`),
      )
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'))
        } catch {
          if (heartbeat) clearInterval(heartbeat)
          if (client) eventClients.delete(client)
        }
      }, 20_000)
      request.signal.addEventListener('abort', () => {
        if (heartbeat) clearInterval(heartbeat)
        if (client) eventClients.delete(client)
      })
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat)
      if (client) eventClients.delete(client)
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}

async function presencePing(request: Request, memberId: string) {
  const body = await readBody(request)
  presence.set(memberId, Date.now())
  broadcast('presence', { online: onlineMembers() })
  return json({ ok: true, online: onlineMembers(), roomId: text(body?.roomId) || null })
}

/**
 * Deleted tasks stay in the table for the undo window. After that the record and
 * its stored files are removed for good.
 */
async function purgeExpiredDeletions() {
  const cutoff = new Date(Date.now() - UNDO_WINDOW_MS).toISOString()
  const rows = db
    .prepare('SELECT id, attachment_id FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at < ?')
    .all(cutoff) as { id: string; attachment_id: string | null }[]

  for (const row of rows) {
    const fileIds = new Set<string>()
    if (row.attachment_id) fileIds.add(row.attachment_id)
    for (const submission of taskSubmissions(row.id)) fileIds.add(submission.file_id)
    db.prepare('DELETE FROM tasks WHERE id = ?').run(row.id)
    await deleteStoredFiles([...fileIds])
  }
}

void purgeExpiredDeletions()

type UploadResult =
  | { ok: true; file: TaskAttachment }
  | { ok: false; error: string }

async function saveUpload(
  file: File,
  ownerId: string,
  roomId: string | null,
): Promise<UploadResult> {
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'That file is larger than 8 MB. Pick a smaller one.' }
  }
  const id = newId('file')
  await Bun.write(join(UPLOAD_DIR, id), file)
  const type = file.type || 'application/octet-stream'
  db.prepare(
    'INSERT INTO files (id, name, type, size, owner_id, room_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(id, file.name, type, file.size, ownerId, roomId, new Date().toISOString())

  const attachment: TaskAttachment = {
    id,
    name: file.name,
    type,
    size: file.size,
    url: `/api/files/${id}`,
  }
  return { ok: true, file: attachment }
}

const attempts = new Map<string, { count: number; resetAt: number }>()

function tooManyAttempts(key: string): boolean {
  const entry = attempts.get(key)
  if (!entry || entry.resetAt < Date.now()) {
    attempts.delete(key)
    return false
  }
  return entry.count >= 5
}

function recordFailure(key: string) {
  const entry = attempts.get(key)
  if (!entry || entry.resetAt < Date.now()) {
    attempts.set(key, { count: 1, resetAt: Date.now() + 60_000 })
    return
  }
  entry.count += 1
}

function clientKey(request: Request, identifier: string): string {
  const address =
    request.headers.get('x-forwarded-for') ?? request.headers.get('host') ?? 'local'
  return `${address}:${identifier.toLowerCase()}`
}

async function signIn(request: Request) {
  const body = await readBody(request)
  const identifier = text(body?.identifier).trim().toLowerCase()
  const password = text(body?.password)
  if (!identifier) return fail('Enter your email or username.')
  if (!password) return fail('Enter your password.')

  const key = clientKey(request, identifier)
  if (tooManyAttempts(key)) {
    return fail('Too many attempts. Wait a minute and try again.', 429)
  }

  const account = db
    .prepare(
      `SELECT a.member_id, a.password_hash, a.salt, m.name
       FROM accounts a JOIN members m ON m.id = a.member_id
       WHERE lower(a.email) = ? OR lower(a.username) = ?`,
    )
    .get(identifier, identifier) as
    | { member_id: string; password_hash: string; salt: string; name: string }
    | null

  if (!account) return fail('We could not find that account.')
  if (!verifyPassword(password, account.salt, account.password_hash)) {
    recordFailure(key)
    return fail('Incorrect password. Please try again.')
  }

  attempts.delete(key)
  const token = createSession(account.member_id)
  return json(
    {
      ok: true,
      message: `Welcome back, ${account.name}!`,
      state: buildState(account.member_id),
    },
    200,
    { 'set-cookie': sessionCookie(token) },
  )
}

async function signUp(request: Request) {
  const body = await readBody(request)
  const name = text(body?.name).trim()
  const email = text(body?.email).trim().toLowerCase()
  const username = text(body?.username).trim().toLowerCase()
  const password = text(body?.password)

  if (name.length < 2) return fail('Enter your full name.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Enter a valid email address.')
  if (username.length < 3) return fail('Username needs at least 3 characters.')
  if (!/^[a-z0-9._-]+$/.test(username)) {
    return fail('Use letters, numbers, dots, dashes or underscores.')
  }
  if (password.length < 6) return fail('Password needs at least 6 characters.')

  const duplicate = db
    .prepare('SELECT 1 FROM accounts WHERE lower(email) = ? OR lower(username) = ?')
    .get(email, username)
  if (duplicate) return fail('That email or username is already registered.')

  const memberId = newId('member')
  const { salt, hash } = hashPassword(password)

  db.transaction(() => {
    db.prepare('INSERT INTO members (id, name, initials, color, role) VALUES (?, ?, ?, ?, ?)').run(
      memberId,
      name,
      makeInitials(name),
      nextAvatarColor(),
      'Member',
    )
    db.prepare(
      'INSERT INTO accounts (id, member_id, email, username, password_hash, salt) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(newId('acc'), memberId, email, username, hash, salt)
  })()

  const token = createSession(memberId)
  bumpVersion()
  return json(
    {
      ok: true,
      message: 'Account created — welcome to G-Lab!',
      state: buildState(memberId),
    },
    200,
    { 'set-cookie': sessionCookie(token) },
  )
}

async function requestReset(request: Request) {
  const body = await readBody(request)
  const identifier = text(body?.identifier).trim().toLowerCase()
  if (!identifier) return fail('Enter your email or username.')

  const account = db
    .prepare(
      'SELECT member_id FROM accounts WHERE lower(email) = ? OR lower(username) = ?',
    )
    .get(identifier, identifier) as { member_id: string } | null
  if (!account) return fail('No account matches that email or username.')

  const code = createResetCode(account.member_id)
  console.log(`[G-Lab] password reset code for ${identifier}: ${code}`)
  return json({
    ok: true,
    message: 'Reset code created. It expires in 15 minutes.',
    devCode: process.env.GLAB_DEV_RESET === '0' ? undefined : code,
  })
}

async function confirmReset(request: Request) {
  const body = await readBody(request)
  const identifier = text(body?.identifier).trim().toLowerCase()
  const code = text(body?.code).trim()
  const password = text(body?.password)

  const account = db
    .prepare(
      'SELECT member_id FROM accounts WHERE lower(email) = ? OR lower(username) = ?',
    )
    .get(identifier, identifier) as { member_id: string } | null
  if (!account) return fail('No account matches that email or username.')
  if (!verifyResetCode(account.member_id, code)) {
    return fail('That reset code is invalid or has expired.')
  }
  if (password.length < 6) return fail('Password needs at least 6 characters.')

  updatePassword(account.member_id, password)
  clearResetCode(account.member_id)
  return json({ ok: true, message: 'Password updated — you can sign in now.' })
}

async function createRoom(request: Request, memberId: string) {
  const body = await readBody(request)
  const title = text(body?.title).trim()
  const description = text(body?.description).trim()
  if (!title) return fail('Give your project a title.')

  const count = db
    .prepare('SELECT COUNT(*) AS count FROM room_members WHERE member_id = ?')
    .get(memberId) as { count: number }
  if (count.count >= 12) return fail('You have reached the room limit (12).')

  const roomId = newId('room')
  const code = generateRoomCode()
  const tones = db.prepare('SELECT COUNT(*) AS count FROM rooms').get() as { count: number }

  db.transaction(() => {
    db.prepare(
      `INSERT INTO rooms (id, title, description, code, tone, deadline, owner_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      roomId,
      title,
      description || 'No description yet.',
      code,
      TONES[tones.count % TONES.length],
      addDays(14),
      memberId,
      new Date().toISOString(),
    )
    db.prepare('INSERT INTO room_members (room_id, member_id) VALUES (?, ?)').run(
      roomId,
      memberId,
    )
    addLog(
      memberId,
      roomId,
      `Created ${title}`,
      `Opened a new project room with code ${code}.`,
      'comment',
    )
  })()

  bumpVersion()
  return okState(memberId, 'Project room created!', { roomId })
}

async function joinRoom(request: Request, memberId: string) {
  const body = await readBody(request)
  const code = text(body?.code).trim().toUpperCase()
  if (!code) return fail('Enter a room code.')

  const room = db.prepare('SELECT * FROM rooms WHERE upper(code) = ?').get(code) as
    | RoomRow
    | null
  if (!room) return fail('No room matches that code.')

  if (!isRoomMember(room.id, memberId)) {
    db.transaction(() => {
      db.prepare('INSERT INTO room_members (room_id, member_id) VALUES (?, ?)').run(
        room.id,
        memberId,
      )
      addLog(
        memberId,
        room.id,
        `Joined ${room.title}`,
        `Entered the workspace with code ${room.code}.`,
        'comment',
      )
    })()
    bumpVersion()
  }

  return okState(memberId, `Joined ${room.title}`, { roomId: room.id })
}

async function removeRoom(memberId: string, roomId: string) {
  const room = memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)

  if (room.owner_id === memberId) {
    const fileIds = (
      db.prepare('SELECT id FROM files WHERE room_id = ?').all(roomId) as { id: string }[]
    ).map((row) => row.id)
    db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId)
    await deleteStoredFiles(fileIds)
    bumpVersion()
    return okState(memberId, `${room.title} deleted`)
  }

  if (!canLeaveRoom(room.owner_id === memberId)) {
    return fail('The project leader must delete the room instead of leaving it.', 403)
  }

  db.prepare('DELETE FROM room_members WHERE room_id = ? AND member_id = ?').run(
    roomId,
    memberId,
  )
  bumpVersion()
  return okState(memberId, `Left ${room.title}`)
}

async function createTask(request: Request, memberId: string, roomId: string) {
  const room = memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (
    !permissions.addTask({
      isLeader: room.owner_id === memberId,
      isAssignee: false,
      status: 'todo',
      hasSubmission: false,
    })
  ) {
    return fail('Only the project leader can add tasks.', 403)
  }

  const body = await readBody(request)
  const title = text(body?.title).trim()
  if (!title) return fail('Add a task title first.')

  const category = text(body?.category) as Category
  if (!CATEGORIES.includes(category)) return fail('Pick a valid category.')
  const priority = text(body?.priority) as Priority
  if (!PRIORITIES.includes(priority)) return fail('Pick a valid priority.')

  const points = num(body?.points) ?? 2
  if (points < 1 || points > 10) return fail('Points must be between 1 and 10.')

  const dueInput = text(body?.due)
  const due = isIsoDate(dueInput) ? dueInput : addDays(5)

  const roomMembers = (
    db.prepare('SELECT member_id FROM room_members WHERE room_id = ?').all(roomId) as {
      member_id: string
    }[]
  ).map((row) => row.member_id)
  const requested = Array.isArray(body?.assignees)
    ? (body.assignees as unknown[]).filter(
        (value): value is string => typeof value === 'string' && roomMembers.includes(value),
      )
    : []
  const assignees = requested.length ? Array.from(new Set(requested)) : [memberId]

  const attachmentId = text(body?.attachmentFileId)
  if (attachmentId) {
    const file = fileById(attachmentId)
    if (!file || file.owner_id !== memberId || file.room_id) {
      return fail('That attachment could not be used.')
    }
  }

  const taskId = newId('task')
  db.transaction(() => {
    db.prepare(
      `INSERT INTO tasks (id, room_id, title, description, category, priority, assignees, due, points, status, completed_at, created_at, revision, attachment_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', NULL, ?, NULL, ?)`,
    ).run(
      taskId,
      roomId,
      title,
      text(body?.description).trim() || null,
      category,
      priority,
      JSON.stringify(assignees),
      due,
      Math.round(points),
      new Date().toISOString(),
      attachmentId || null,
    )
    if (attachmentId) {
      db.prepare('UPDATE files SET room_id = ? WHERE id = ?').run(roomId, attachmentId)
    }
    addLog(
      memberId,
      roomId,
      `Created ${title}`,
      `Added a new work item to the ${room.title} To-do column.`,
      'comment',
    )
  })()

  bumpVersion()
  return okState(memberId, '1 task added to To-do')
}

async function updateTask(request: Request, memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const isOwner = room.owner_id === memberId
  if (!isOwner) {
    return fail('Only the project leader can edit this task.', 403)
  }

  const body = await readBody(request)
  const updates: string[] = []
  const values: (string | number | null)[] = []

  if (body?.title !== undefined) {
    const title = text(body.title).trim()
    if (!title) return fail('Give your task a title.')
    if (title.length > 90) return fail('Keep the title under 90 characters.')
    updates.push('title = ?')
    values.push(title)
  }
  if (body?.description !== undefined) {
    const description = text(body.description).trim()
    if (description.length > 300) return fail('Keep the description under 300 characters.')
    updates.push('description = ?')
    values.push(description || null)
  }
  if (body?.category !== undefined) {
    const category = text(body.category) as Category
    if (!CATEGORIES.includes(category)) return fail('Pick a valid category.')
    updates.push('category = ?')
    values.push(category)
  }
  if (body?.priority !== undefined) {
    const priority = text(body.priority) as Priority
    if (!PRIORITIES.includes(priority)) return fail('Pick a valid priority.')
    updates.push('priority = ?')
    values.push(priority)
  }
  if (body?.points !== undefined) {
    const points = num(body.points)
    if (points === null || points < 1 || points > 10) {
      return fail('Points must be between 1 and 10.')
    }
    updates.push('points = ?')
    values.push(Math.round(points))
  }
  if (body?.due !== undefined) {
    const due = text(body.due)
    if (!isIsoDate(due)) return fail('Pick a valid due date.')
    updates.push('due = ?')
    values.push(due)
  }
  if (body?.assignees !== undefined) {
    const roomMembers = (
      db
        .prepare('SELECT member_id FROM room_members WHERE room_id = ?')
        .all(task.room_id) as { member_id: string }[]
    ).map((row) => row.member_id)
    const requested = Array.isArray(body.assignees)
      ? (body.assignees as unknown[]).filter(
          (value): value is string => typeof value === 'string' && roomMembers.includes(value),
        )
      : []
    if (!requested.length) return fail('Pick at least one assignee.')
    updates.push('assignees = ?')
    values.push(JSON.stringify(Array.from(new Set(requested))))
  }

  if (!updates.length) return fail('Nothing to update.')

  db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`).run(...values, taskId)
  bumpVersion()
  return okState(memberId, 'Task updated')
}

async function deleteTask(memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const assignees = taskAssignees(taskId)
  const allowed = permissions.deleteTask({
    isLeader: room.owner_id === memberId,
    isAssignee: assignees.includes(memberId),
    status: task.status,
    hasSubmission: taskSubmissions(taskId).length > 0,
  })
  if (!allowed) return fail('You can only delete tasks assigned to you.', 403)

  const deletedAt = new Date().toISOString()
  db.prepare('UPDATE tasks SET deleted_at = ? WHERE id = ?').run(deletedAt, taskId)
  addLog(
    memberId,
    task.room_id,
    `Deleted ${task.title}`,
    `Removed the task from the ${room.title} board. Undo is available for 10 minutes.`,
    'progress',
  )
  bumpVersion()

  return okState(memberId, `${task.title} deleted`, {
    undo: {
      taskId,
      title: task.title,
      expiresAt: new Date(Date.parse(deletedAt) + UNDO_WINDOW_MS).toISOString(),
    },
  })
}

async function restoreTask(memberId: string, taskId: string) {
  const row = db
    .prepare('SELECT id, room_id, title, deleted_at FROM tasks WHERE id = ?')
    .get(taskId) as { id: string; room_id: string; title: string; deleted_at: string | null } | null
  if (!row) return fail('Task not found.', 404)
  const room = memberRoom(row.room_id, memberId)
  if (!room) return fail('Task not found.', 404)
  if (!row.deleted_at) return fail('This task is already on the board.')

  const deletedAt = Date.parse(row.deleted_at)
  if (Number.isNaN(deletedAt) || Date.now() - deletedAt > UNDO_WINDOW_MS) {
    await purgeExpiredDeletions()
    return fail('The undo window for this task has passed.', 410)
  }

  db.prepare('UPDATE tasks SET deleted_at = NULL WHERE id = ?').run(taskId)
  addLog(memberId, row.room_id, `Restored ${row.title}`, 'Put the task back on the board.', 'progress')
  bumpVersion()
  return okState(memberId, `${row.title} restored`)
}

/**
 * One transition path for the arrow buttons and drag & drop, so both entry
 * points apply the same permission matrix, logging and notifications.
 */
async function changeTaskStatus(
  memberId: string,
  task: TaskRow,
  room: RoomRow,
  nextStatus: Status,
) {
  const assignees = taskAssignees(task.id)
  const hasSubmission = taskSubmissions(task.id).length > 0
  const context = {
    isLeader: room.owner_id === memberId,
    isAssignee: assignees.includes(memberId),
    status: task.status,
    hasSubmission,
  }
  if (!canSetTaskStatus(context, nextStatus)) {
    if (nextStatus === 'approval' && task.status !== 'progress') {
      return fail('Move the task to In progress before sending it for approval.')
    }
    if (nextStatus === 'approval' && !hasSubmission) {
      return fail('Attach your completed work before submitting for approval.')
    }
    return fail('You do not have permission to move this task there.', 403)
  }

  db.prepare('UPDATE tasks SET status = ?, completed_at = ? WHERE id = ?').run(
    nextStatus,
    nextStatus === 'done' ? new Date().toISOString() : null,
    task.id,
  )

  if (task.status === 'done') {
    addLog(
      memberId,
      task.room_id,
      `Reopened ${task.title}`,
      `Moved the approved task back to ${STATUS_LABEL[nextStatus]} in ${room.title}.`,
      'progress',
    )
    bumpVersion()
    return okState(memberId, `Moved ${task.title} back to ${STATUS_LABEL[nextStatus]}`)
  }

  if (nextStatus === 'approval') {
    addLog(
      memberId,
      task.room_id,
      `Submitted ${task.title} for approval`,
      'The task is now waiting for the Project Leader to review it.',
      'progress',
    )
    notifyLeader(room, memberId, {
      kind: 'submitted',
      title: `${task.title} needs your approval`,
      body: `${memberName(memberId)} submitted this task in ${room.title}.`,
      taskId: task.id,
    })
    bumpVersion()
    return okState(memberId, `${task.title} submitted for approval`)
  }

  if (nextStatus === 'done') {
    addLog(
      memberId,
      task.room_id,
      `Approved ${task.title}`,
      `Approved the submitted work in ${room.title}.`,
      'done',
    )
    notifyAssignees(task.id, memberId, {
      kind: 'approved',
      roomId: room.id,
      title: `${task.title} was approved`,
      body: `${memberName(memberId)} approved your work in ${room.title}.`,
    })
    bumpVersion()
    return okState(memberId, `Approved ${task.title}`)
  }

  const reopened = task.status === 'approval'
  addLog(
    memberId,
    task.room_id,
    `Moved ${task.title} to ${STATUS_LABEL[nextStatus]}`,
    `${reopened ? 'Sent the task back' : 'Updated the task status'} in ${room.title}.`,
    'progress',
  )
  bumpVersion()
  return okState(
    memberId,
    reopened
      ? `Sent ${task.title} back to ${STATUS_LABEL[nextStatus]}`
      : `Moved ${task.title} to ${STATUS_LABEL[nextStatus]}`,
  )
}

async function setTaskStatus(request: Request, memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const body = await readBody(request)
  const nextStatus = text(body?.status) as Status
  if (!STATUS_ORDER.includes(nextStatus)) return fail('Pick a valid column.')
  if (nextStatus === task.status) return okState(memberId)
  return changeTaskStatus(memberId, task, room, nextStatus)
}

async function moveTask(request: Request, memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const body = await readBody(request)
  const direction = num(body?.direction)
  if (direction !== -1 && direction !== 1) return fail('Pick a valid direction.')

  const index = STATUS_ORDER.indexOf(task.status)
  const nextIndex = Math.min(STATUS_ORDER.length - 1, Math.max(0, index + direction))
  if (nextIndex === index) return fail('This task cannot move any further.')
  // Reopening approved work goes straight back to In progress, not to the
  // approval queue it came from.
  const nextStatus =
    task.status === 'done' && direction === -1 ? 'progress' : STATUS_ORDER[nextIndex]
  return changeTaskStatus(memberId, task, room, nextStatus)
}

async function submitTask(memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  if (task.status === 'approval') return okState(memberId, `${task.title} submitted for approval`)
  if (task.status === 'done') return fail('This task is already approved.')

  const allowed = permissions.submitForApproval({
    isLeader: room.owner_id === memberId,
    isAssignee: taskAssignees(taskId).includes(memberId),
    status: task.status,
    hasSubmission: taskSubmissions(taskId).length > 0,
  })
  if (!allowed) {
    if (!taskSubmissions(taskId).length) {
      return fail('Attach your completed work before submitting for approval.')
    }
    return fail('Only the project leader or an assignee can submit this task.', 403)
  }

  db.prepare("UPDATE tasks SET status = 'approval', completed_at = NULL WHERE id = ?").run(taskId)
  addLog(
    memberId,
    task.room_id,
    `Submitted ${task.title} for approval`,
    'The task is now waiting for the Project Leader to review it.',
    'progress',
  )
  notifyLeader(room, memberId, {
    kind: 'submitted',
    title: `${task.title} needs your approval`,
    body: `${memberName(memberId)} submitted this task in ${room.title}.`,
    taskId,
  })
  bumpVersion()
  return okState(memberId, `${task.title} submitted for approval`)
}

async function requestRevision(request: Request, memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const allowed = permissions.requestRevision({
    isLeader: room.owner_id === memberId,
    isAssignee: taskAssignees(taskId).includes(memberId),
    status: task.status,
    hasSubmission: taskSubmissions(taskId).length > 0,
  })
  if (!allowed) {
    if (room.owner_id !== memberId) return fail('Only the project leader can request a revision.')
    return fail('Only tasks waiting for approval can be revised.')
  }

  const body = await readBody(request)
  const note = text(body?.note).trim()
  if (!note) return fail('Add a revision note for the assignee.')
  if (note.length > 400) return fail('Keep the revision note under 400 characters.')

  const at = new Date().toISOString()
  const revision = JSON.stringify({ note, by: memberId, at })
  db.transaction(() => {
    db.prepare(
      "UPDATE tasks SET status = 'progress', completed_at = NULL, revision = ? WHERE id = ?",
    ).run(revision, taskId)
    db.prepare('INSERT INTO revisions (id, task_id, note, by, at) VALUES (?, ?, ?, ?, ?)').run(
      newId('rev'),
      taskId,
      note,
      memberId,
      at,
    )
  })()
  addLog(memberId, task.room_id, `Requested revision on ${task.title}`, note, 'progress')
  notifyAssignees(taskId, memberId, {
    kind: 'revision',
    roomId: room.id,
    title: `Revision requested on ${task.title}`,
    body: `${memberName(memberId)}: ${note}`,
  })
  bumpVersion()
  return okState(memberId, `Revision requested for ${task.title}`)
}

async function submitWork(request: Request, memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const permitted = permissions.attachWork({
    isLeader: room.owner_id === memberId,
    isAssignee: taskAssignees(taskId).includes(memberId),
    status: task.status,
    hasSubmission: taskSubmissions(taskId).length > 0,
  })
  if (!permitted) {
    if (task.status === 'approval' || task.status === 'done') {
      return fail('This task can no longer receive new work.')
    }
    return fail('Only the assignee can attach work to this task.', 403)
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return fail('Pick a file to attach.')

  const saved = await saveUpload(file, memberId, task.room_id)
  if (!saved.ok) return fail(saved.error, 413)

  db.transaction(() => {
    db.prepare(
      'INSERT INTO submissions (id, task_id, member_id, file_id, at) VALUES (?, ?, ?, ?, ?)',
    ).run(newId('sub'), taskId, memberId, saved.file.id, new Date().toISOString())
    addLog(
      memberId,
      task.room_id,
      `Attached work to ${task.title}`,
      `Uploaded ${saved.file.name} as task evidence.`,
      'comment',
    )
  })()

  bumpVersion()
  return okState(memberId, `${saved.file.name} attached`)
}

async function removeSubmission(memberId: string, taskId: string, submissionId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const row = db
    .prepare('SELECT id, file_id, member_id FROM submissions WHERE id = ? AND task_id = ?')
    .get(submissionId, taskId) as
    | { id: string; file_id: string; member_id: string }
    | null
  if (!row) return fail('That file is no longer attached.', 404)

  const allowed = canDeleteSubmission(
    room.owner_id === memberId,
    row.member_id === memberId,
    task.status,
  )
  if (!allowed) {
    if (task.status === 'approval' || task.status === 'done') {
      return fail('Files are locked once the task is sent for approval.', 409)
    }
    return fail('You can only remove files you uploaded.', 403)
  }

  const file = fileById(row.file_id)
  db.transaction(() => {
    db.prepare('DELETE FROM submissions WHERE id = ?').run(submissionId)
    addLog(
      memberId,
      task.room_id,
      `Removed a file from ${task.title}`,
      `${file?.name ?? 'A file'} was removed before approval.`,
      'comment',
    )
  })()
  await deleteStoredFiles([row.file_id])
  bumpVersion()
  return okState(memberId, `${file?.name ?? 'File'} removed`)
}

async function uploadFile(request: Request, memberId: string) {
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return fail('Pick a file to upload.')

  const saved = await saveUpload(file, memberId, null)
  if (!saved.ok) return fail(saved.error, 413)

  return json({ ok: true, file: saved.file })
}

async function serveFile(memberId: string | null, fileId: string) {
  const file = fileById(fileId)
  if (!file) return fail('File not found.', 404)

  const allowed = file.room_id
    ? Boolean(memberId && isRoomMember(file.room_id, memberId))
    : file.owner_id === memberId
  if (!allowed) return fail('You do not have access to this file.', 403)

  const path = join(UPLOAD_DIR, file.id)
  const stored = Bun.file(path)
  if (!(await stored.exists())) return fail('File is missing from storage.', 404)

  const inline = /^image\/|^application\/pdf$/.test(file.type)
  const disposition = `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(
    file.name,
  )}`

  return new Response(stored, {
    headers: {
      'content-type': file.type,
      'content-disposition': disposition,
      'cache-control': 'private, max-age=60',
      'x-content-type-options': 'nosniff',
    },
  })
}

async function addComment(request: Request, memberId: string, taskId: string) {
  const task = taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)
  if (!canComment(isRoomMember(task.room_id, memberId))) {
    return fail('Only room members can comment on this task.', 403)
  }

  const body = await readBody(request)
  const message = text(body?.body).trim()
  if (!message) return fail('Write a comment first.')
  if (message.length > 600) return fail('Keep the comment under 600 characters.')

  const at = new Date().toISOString()
  db.transaction(() => {
    db.prepare(
      'INSERT INTO comments (id, task_id, member_id, body, at) VALUES (?, ?, ?, ?, ?)',
    ).run(newId('comment'), taskId, memberId, message, at)
    addLog(memberId, task.room_id, `Commented on ${task.title}`, message, 'comment')
  })()

  const recipients = new Set([room.owner_id, ...taskAssignees(taskId)])
  recipients.delete(memberId)
  for (const recipient of recipients) {
    notifyMember(recipient, {
      kind: 'comment',
      title: `New comment on ${task.title}`,
      body: `${memberName(memberId)}: ${message}`,
      roomId: room.id,
      taskId,
    })
  }

  bumpVersion()
  return okState(memberId, 'Comment posted')
}

async function removeComment(memberId: string, commentId: string) {
  const row = db
    .prepare('SELECT id, task_id, member_id FROM comments WHERE id = ?')
    .get(commentId) as { id: string; task_id: string; member_id: string } | null
  if (!row) return fail('Comment not found.', 404)
  const task = taskById(row.task_id)
  if (!task) return fail('Task not found.', 404)
  const room = memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  if (!canDeleteComment(room.owner_id === memberId, row.member_id === memberId)) {
    return fail('You can only delete your own comments.', 403)
  }

  db.prepare('DELETE FROM comments WHERE id = ?').run(commentId)
  addLog(memberId, task.room_id, `Removed a comment on ${task.title}`, 'A comment was deleted.', 'comment')
  bumpVersion()
  return okState(memberId, 'Comment deleted')
}

async function markNotificationsRead(request: Request, memberId: string) {
  const body = await readBody(request)
  const ids = Array.isArray(body?.ids)
    ? (body.ids as unknown[]).filter((value): value is string => typeof value === 'string')
    : []
  const now = new Date().toISOString()

  if (ids.length) {
    const statement = db.prepare(
      'UPDATE notifications SET read_at = ? WHERE id = ? AND member_id = ? AND read_at IS NULL',
    )
    for (const id of ids) statement.run(now, id, memberId)
  } else {
    db.prepare('UPDATE notifications SET read_at = ? WHERE member_id = ? AND read_at IS NULL').run(
      now,
      memberId,
    )
  }

  bumpVersion()
  return okState(memberId, ids.length ? 'Notification marked as read' : 'Notifications cleared')
}

async function importRoomData(request: Request, memberId: string, roomId: string) {
  const room = memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) return fail('Only the project leader can import tasks.', 403)

  const body = await readBody(request)
  const rows = Array.isArray(body?.tasks) ? (body.tasks as unknown[]) : null
  if (!rows) return fail('This backup file has no task list.')
  if (rows.length === 0) return fail('The backup file has no tasks to import.')
  if (rows.length > 200) return fail('Import at most 200 tasks at a time.')

  const people = db
    .prepare(
      `SELECT m.id, m.name FROM room_members rm
       JOIN members m ON m.id = rm.member_id WHERE rm.room_id = ?`,
    )
    .all(roomId) as { id: string; name: string }[]
  const byName = new Map(people.map((person) => [person.name.trim().toLowerCase(), person.id]))
  const memberFor = (value: unknown): string | null => {
    if (typeof value !== 'string') return null
    return byName.get(value.trim().toLowerCase()) ?? null
  }

  interface PreparedComment {
    author: string
    body: string
    at: string
  }
  interface PreparedRevision {
    by: string
    note: string
    at: string
  }
  interface PreparedTask {
    id: string
    title: string
    description: string | null
    category: Category
    priority: Priority
    assignees: string[]
    due: string
    points: number
    status: Status
    createdAt: string
    completedAt: string | null
    comments: PreparedComment[]
    revisions: PreparedRevision[]
  }

  const prepared: PreparedTask[] = []
  for (let index = 0; index < rows.length; index += 1) {
    const raw = rows[index]
    if (!raw || typeof raw !== 'object') return fail(`Task ${index + 1} is not valid.`)
    const item = raw as Record<string, unknown>

    const title = text(item.title).trim()
    if (!title) return fail(`Task ${index + 1} needs a title.`)
    if (title.length > 90) return fail(`Task ${index + 1} has a title longer than 90 characters.`)
    const description = text(item.description).trim()
    if (description.length > 300) {
      return fail(`Task ${index + 1} has a description longer than 300 characters.`)
    }

    const rawCategory = text(item.category) as Category
    const rawPriority = text(item.priority) as Priority
    const rawStatus = text(item.status) as Status
    const points = num(item.points) ?? 2
    const due = isIsoDate(text(item.due)) ? text(item.due) : addDays(5)
    const createdAt = Number.isNaN(Date.parse(text(item.createdAt)))
      ? new Date().toISOString()
      : new Date(text(item.createdAt)).toISOString()
    const status = STATUS_ORDER.includes(rawStatus) ? rawStatus : 'todo'
    const completedAt =
      status === 'done'
        ? Number.isNaN(Date.parse(text(item.completedAt)))
          ? new Date().toISOString()
          : new Date(text(item.completedAt)).toISOString()
        : null

    const names = Array.isArray(item.assignees)
      ? (item.assignees as unknown[]).filter(
          (value): value is string => typeof value === 'string',
        )
      : []
    const mapped = names.map(memberFor).filter((id): id is string => Boolean(id))

    const comments = (Array.isArray(item.comments) ? (item.comments as unknown[]) : [])
      .slice(0, 100)
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const comment = entry as Record<string, unknown>
        const commentBody = text(comment.body).trim().slice(0, 600)
        if (!commentBody) return null
        const at = Number.isNaN(Date.parse(text(comment.at)))
          ? new Date().toISOString()
          : new Date(text(comment.at)).toISOString()
        return { author: memberFor(comment.author) ?? memberId, body: commentBody, at }
      })
      .filter((entry): entry is PreparedComment => Boolean(entry))

    const revisions = (Array.isArray(item.revisions) ? (item.revisions as unknown[]) : [])
      .slice(0, 50)
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const revision = entry as Record<string, unknown>
        const note = text(revision.note).trim().slice(0, 400)
        if (!note) return null
        const at = Number.isNaN(Date.parse(text(revision.at)))
          ? new Date().toISOString()
          : new Date(text(revision.at)).toISOString()
        return { by: memberFor(revision.by) ?? memberId, note, at }
      })
      .filter((entry): entry is PreparedRevision => Boolean(entry))

    prepared.push({
      id: newId('task'),
      title,
      description: description || null,
      category: CATEGORIES.includes(rawCategory) ? rawCategory : 'OTHER',
      priority: PRIORITIES.includes(rawPriority) ? rawPriority : 'med',
      assignees: mapped.length ? [...new Set(mapped)] : [memberId],
      due,
      points: Math.min(10, Math.max(1, Math.round(points))),
      status,
      createdAt,
      completedAt,
      comments,
      revisions,
    })
  }

  db.transaction(() => {
    for (const task of prepared) {
      db.prepare(
        `INSERT INTO tasks (id, room_id, title, description, category, priority, assignees,
          due, points, status, completed_at, created_at, revision, attachment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(
        task.id,
        roomId,
        task.title,
        task.description,
        task.category,
        task.priority,
        JSON.stringify(task.assignees),
        task.due,
        task.points,
        task.status,
        task.completedAt,
        task.createdAt,
      )
      for (const comment of task.comments) {
        db.prepare(
          'INSERT INTO comments (id, task_id, member_id, body, at) VALUES (?, ?, ?, ?, ?)',
        ).run(newId('comment'), task.id, comment.author, comment.body, comment.at)
      }
      for (const revision of task.revisions) {
        db.prepare('INSERT INTO revisions (id, task_id, note, by, at) VALUES (?, ?, ?, ?, ?)').run(
          newId('rev'),
          task.id,
          revision.note,
          revision.by,
          revision.at,
        )
      }
    }
    addLog(
      memberId,
      roomId,
      `Imported ${prepared.length} tasks`,
      `Restored a JSON backup into ${room.title}.`,
      'comment',
    )
  })()

  bumpVersion()
  return okState(
    memberId,
    `${prepared.length} task${prepared.length === 1 ? '' : 's'} imported`,
  )
}

async function resetRoomData(memberId: string, roomId: string) {
  const room = memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) {
    return fail('Only the project leader can reset this room.', 403)
  }

  const fileIds = (
    db.prepare('SELECT id FROM files WHERE room_id = ?').all(roomId) as { id: string }[]
  ).map((row) => row.id)

  db.transaction(() => {
    db.prepare('DELETE FROM tasks WHERE room_id = ?').run(roomId)
    addLog(
      memberId,
      roomId,
      `Reset ${room.title}`,
      'Every task, submission and comment was cleared from the room.',
      'progress',
    )
  })()

  await deleteStoredFiles(fileIds)
  bumpVersion()
  return okState(memberId, `${room.title} data reset`)
}

async function splitTasksWithAi(request: Request, memberId: string, roomId: string) {
  const room = memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) {
    return fail('Only the project leader can use AI planning.', 403)
  }
  if (!geminiConfigured()) {
    return fail(
      'Gemini is not configured on the server. Add GEMINI_API_KEY to .env and restart.',
      503,
    )
  }
  if (!allowAiRequest(memberId)) {
    return fail('You have reached the AI request limit. Try again in a minute.', 429)
  }

  const body = await readBody(request)
  const notes = text(body?.notes).trim().slice(0, 1200)
  const requestedCount = Math.round(num(body?.count) ?? 5)
  const count = Math.min(8, Math.max(3, requestedCount))

  const state = buildState(memberId)
  const roomState = state.rooms.find((item) => item.id === roomId)
  if (!roomState) return fail('Room not found.', 404)

  const members = roomState.memberIds
    .map((id) => state.members.find((member) => member.id === id))
    .filter((member): member is NonNullable<typeof member> => Boolean(member))
  const existingTasks = roomState.tasks.map((task) => ({
    title: task.title,
    status: STATUS_LABEL[task.status],
    assignees: task.assignees.map(
      (id) => state.members.find((member) => member.id === id)?.name ?? 'Member',
    ),
  }))

  try {
    const plan = await generateTaskPlan({
      roomTitle: room.title,
      roomDescription: room.description,
      deadline: room.deadline,
      today: isoDate(new Date()),
      ownerId: room.owner_id,
      members: members.map((member) => ({
        id: member.id,
        name: member.name,
        role: member.role,
      })),
      existingTasks,
      notes,
      count,
    })
    return json({ ok: true, model: plan.model, tasks: plan.tasks })
  } catch (error) {
    if (error instanceof GeminiPlanError) {
      return fail(error.message, error.status)
    }
    console.error('[G-Lab] Gemini planning failed', error)
    return fail('Could not generate tasks with Gemini right now.', 502)
  }
}

const server = Bun.serve({
  port: PORT,
  hostname: '127.0.0.1',
  async fetch(request) {
    try {
      const url = new URL(request.url)
      const path = url.pathname
      const method = request.method
      const memberId = sessionMember(request)

      if (method === 'GET' && path === '/api/health') {
        return json({ ok: true })
      }

      if (method === 'POST' && path === '/api/auth/signin') return signIn(request)
      if (method === 'POST' && path === '/api/auth/signup') return signUp(request)
      if (method === 'POST' && path === '/api/auth/signout') {
        destroySession(request)
        return json(
          { ok: true, state: buildState(null) },
          200,
          { 'set-cookie': clearedSessionCookie() },
        )
      }
      if (method === 'POST' && path === '/api/auth/reset/request') return requestReset(request)
      if (method === 'POST' && path === '/api/auth/reset/confirm') return confirmReset(request)

      if (method === 'GET' && path === '/api/state') {
        return json({ ok: true, state: buildState(memberId) })
      }

      if (method === 'GET' && path === '/api/events') {
        if (!memberId) return fail('Sign in first.', 401)
        return eventStream(request)
      }

      if (method === 'POST' && path === '/api/presence') {
        if (!memberId) return fail('Sign in first.', 401)
        return presencePing(request, memberId)
      }

      if (method === 'POST' && path === '/api/uploads') {
        if (!memberId) return fail('Sign in first.', 401)
        return uploadFile(request, memberId)
      }

      const fileMatch = path.match(/^\/api\/files\/([A-Za-z0-9-]+)$/)
      if (method === 'GET' && fileMatch) {
        return serveFile(memberId, fileMatch[1])
      }

      if (!memberId) return fail('Sign in first.', 401)

      if (method === 'POST' && path === '/api/rooms') return createRoom(request, memberId)
      if (method === 'POST' && path === '/api/rooms/join') return joinRoom(request, memberId)
      if (method === 'POST' && path === '/api/notifications/read') {
        return markNotificationsRead(request, memberId)
      }

      const commentDelete = path.match(/^\/api\/comments\/([A-Za-z0-9-]+)$/)
      if (method === 'DELETE' && commentDelete) {
        return removeComment(memberId, commentDelete[1])
      }

      const roomDelete = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)$/)
      if (method === 'DELETE' && roomDelete) {
        return removeRoom(memberId, roomDelete[1])
      }

      const roomTasks = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/tasks$/)
      if (method === 'POST' && roomTasks) {
        return createTask(request, memberId, roomTasks[1])
      }

      const roomAi = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/ai\/split$/)
      if (method === 'POST' && roomAi) {
        return splitTasksWithAi(request, memberId, roomAi[1])
      }

      const roomData = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/(import|reset)$/)
      if (method === 'POST' && roomData) {
        if (roomData[2] === 'import') return importRoomData(request, memberId, roomData[1])
        return resetRoomData(memberId, roomData[1])
      }

      const taskPatch = path.match(/^\/api\/tasks\/([A-Za-z0-9-]+)$/)
      if (taskPatch && method === 'PATCH') return updateTask(request, memberId, taskPatch[1])
      if (taskPatch && method === 'DELETE') return deleteTask(memberId, taskPatch[1])

      const submissionDelete = path.match(
        /^\/api\/tasks\/([A-Za-z0-9-]+)\/submissions\/([A-Za-z0-9-]+)$/,
      )
      if (method === 'DELETE' && submissionDelete) {
        return removeSubmission(memberId, submissionDelete[1], submissionDelete[2])
      }

      const taskStatus = path.match(/^\/api\/tasks\/([A-Za-z0-9-]+)\/status$/)
      if (method === 'POST' && taskStatus) {
        return setTaskStatus(request, memberId, taskStatus[1])
      }

      const taskAction = path.match(
        /^\/api\/tasks\/([A-Za-z0-9-]+)\/(move|submit|revision|submissions|comments|restore)$/,
      )
      if (taskAction && method === 'POST') {
        const [, taskId, action] = taskAction
        if (action === 'move') return moveTask(request, memberId, taskId)
        if (action === 'submit') return submitTask(memberId, taskId)
        if (action === 'revision') return requestRevision(request, memberId, taskId)
        if (action === 'submissions') return submitWork(request, memberId, taskId)
        if (action === 'comments') return addComment(request, memberId, taskId)
        if (action === 'restore') return restoreTask(memberId, taskId)
      }

      return fail('Not found.', 404)
    } catch (error) {
      console.error('[G-Lab] API error', error)
      return fail('Something went wrong on the server.', 500)
    }
  },
})

console.log(`[G-Lab] API listening on http://127.0.0.1:${server.port}`)
