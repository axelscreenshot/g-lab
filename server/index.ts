import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { HandleUploadBody } from '@vercel/blob/client'
import type {
  Category,
  LogTone,
  Notification,
  PersonalTaskColor,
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
  dbAll,
  dbGet,
  dbRun,
  dbTransaction,
  initializeDatabase,
  isRoomMember,
  listOnlineMemberIds,
  newId,
  onVersionChange,
  prunePresence,
  removePresence,
  roomById,
  touchPresence,
  usesNeonDatabase,
} from './db'
import {
  canComment,
  canDeleteComment,
  canDeleteSubmission,
  canLeaveRoom,
  canSetTaskStatus,
  permissions,
} from './permissions'
import {
  GeminiPlanError,
  generateReassignmentPlan,
  generateTaskPlan,
  geminiConfigured,
  type SplitSourceTask,
  type TaskAssignment,
} from './gemini'

await initializeDatabase()
if (!process.env.VERCEL && !usesNeonDatabase) {
  const { ensureDemoTeamRoom, seedIfEmpty } = await import('./seed')
  await seedIfEmpty()
  await ensureDemoTeamRoom()
}

const PORT = Number(process.env.GLAB_API_PORT ?? 5175)
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const DAY = 86_400_000
const UNDO_WINDOW_MS = 10 * 60 * 1000
const PRESENCE_TTL_MS = 30_000
const DEV_PASSWORD_RESET_ENABLED =
  !process.env.VERCEL &&
  process.env.NODE_ENV !== 'production' &&
  process.env.GLAB_DEV_RESET !== '0'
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
const PERSONAL_TASK_COLORS: PersonalTaskColor[] = ['teal', 'sky', 'emerald', 'amber', 'rose', 'violet']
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
  icon_id: string | null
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
  blob_path: string | null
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

async function okState(
  memberId: string | null,
  message?: string,
  extra: Record<string, unknown> = {},
) {
  return json({ ok: true, message, state: await buildState(memberId), ...extra })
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

async function nextAvatarColor(): Promise<string> {
  const used = new Set((await dbAll<{ color: string }>('SELECT color FROM members')).map((row) => row.color))
  return AVATAR_COLORS.find((color) => !used.has(color)) ?? AVATAR_COLORS[0]
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

async function generateRoomCode(): Promise<string> {
  const existing = new Set(
    (await dbAll<{ code: string }>('SELECT code FROM rooms')).map((row) => row.code.toUpperCase()),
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

async function addLog(
  memberId: string,
  roomId: string | null,
  action: string,
  detail: string,
  tone: LogTone,
) {
  await dbRun(
    'INSERT INTO logs (id, user_id, room_id, action, detail, at, tone) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId('log'),
    memberId,
    roomId,
    action,
    detail,
    new Date().toISOString(),
    tone,
  )
}

async function memberRoom(roomId: string, memberId: string): Promise<RoomRow | null> {
  const room = await roomById(roomId)
  if (!room || !(await isRoomMember(roomId, memberId))) return null
  return room
}

function taskById(taskId: string): Promise<TaskRow | null> {
  return dbGet<TaskRow>(
    'SELECT id, room_id, title, status, revision, attachment_id FROM tasks WHERE id = ? AND deleted_at IS NULL',
    taskId,
  )
}

async function taskAssignees(taskId: string): Promise<string[]> {
  const row = await dbGet<{ assignees: string }>(
    'SELECT assignees FROM tasks WHERE id = ?',
    taskId,
  )
  if (!row) return []
  try {
    return JSON.parse(row.assignees) as string[]
  } catch {
    return []
  }
}

async function memberName(memberId: string): Promise<string> {
  const row = await dbGet<{ name: string }>('SELECT name FROM members WHERE id = ?', memberId)
  return row?.name ?? 'A teammate'
}

async function fileById(fileId: string | null): Promise<FileRow | null> {
  if (!fileId) return null
  return dbGet<FileRow>(
    'SELECT id, name, type, size, owner_id, room_id, blob_path FROM files WHERE id = ?',
    fileId,
  )
}

function taskSubmissions(taskId: string): Promise<{ id: string; file_id: string }[]> {
  return dbAll<{ id: string; file_id: string }>(
    'SELECT id, file_id FROM submissions WHERE task_id = ?',
    taskId,
  )
}

async function deleteStoredFiles(fileIds: string[]) {
  for (const id of fileIds) {
    const file = await fileById(id)
    if (file?.blob_path) {
      const { del } = await import('@vercel/blob')
      await del(file.blob_path)
    }
    await dbRun('DELETE FROM files WHERE id = ?', id)
    if (!file?.blob_path) await unlink(join(UPLOAD_DIR, id)).catch(() => {})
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

async function notifyMember(memberId: string, input: NotifyInput) {
  await dbRun(
    `INSERT INTO notifications (id, member_id, kind, title, body, room_id, task_id, at, read_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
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

async function notifyAssignees(
  taskId: string,
  excludeMemberId: string | null,
  input: Omit<NotifyInput, 'taskId'>,
) {
  for (const assignee of await taskAssignees(taskId)) {
    if (assignee !== excludeMemberId) await notifyMember(assignee, { ...input, taskId })
  }
}

async function notifyLeader(
  room: RoomRow,
  excludeMemberId: string | null,
  input: Omit<NotifyInput, 'roomId' | 'taskId'> & { taskId: string },
) {
  if (room.owner_id !== excludeMemberId) {
    await notifyMember(room.owner_id, { ...input, roomId: room.id })
  }
}

type EventClient = {
  controller: ReadableStreamDefaultController<Uint8Array>
  memberId: string
}

const encoder = new TextEncoder()
const eventClients = new Set<EventClient>()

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

function onlineMembers(): Promise<string[]> {
  return listOnlineMemberIds(PRESENCE_TTL_MS)
}

async function setPresenceClient(memberId: string, clientId: string): Promise<string[]> {
  const online = await touchPresence(memberId, clientId, PRESENCE_TTL_MS)
  broadcast('presence', { online })
  return online
}

async function clearPresenceClient(memberId: string, clientId: string): Promise<boolean> {
  const removed = await removePresence(memberId, clientId)
  if (removed) broadcast('presence', { online: await onlineMembers() })
  return removed
}

onVersionChange((version) => broadcast('state', { version }))

setInterval(() => {
  void prunePresence(PRESENCE_TTL_MS).then(async (pruned) => {
    if (pruned) broadcast('presence', { online: await onlineMembers() })
  }).catch(() => {
    /* the next heartbeat retries */
  })
}, 10_000)

async function eventStream(
  request: Request,
  memberId: string,
  clientId: string,
): Promise<Response> {
  let client: EventClient | null = null
  let heartbeat: ReturnType<typeof setInterval> | null = null
  let cleaned = false

  const cleanup = () => {
    if (heartbeat) clearInterval(heartbeat)
    if (client) eventClients.delete(client)
    if (cleaned) return
    cleaned = true
    if (clientId) void clearPresenceClient(memberId, clientId).catch(() => {})
  }

  const initialOnline = await onlineMembers()

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      client = { controller, memberId }
      eventClients.add(client)
      controller.enqueue(
        encoder.encode(`event: hello\ndata: ${JSON.stringify({ online: initialOnline })}\n\n`),
      )
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'))
        } catch {
          cleanup()
        }
      }, 20_000)
      request.signal.addEventListener('abort', cleanup)
    },
    cancel() {
      cleanup()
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
  const clientId = text(body?.clientId).trim() || `legacy-${memberId}`
  const online = await setPresenceClient(memberId, clientId)
  return json({ ok: true, online, roomId: text(body?.roomId) || null })
}

async function presenceLeave(request: Request, memberId: string) {
  const body = await readBody(request)
  const clientId = text(body?.clientId).trim()
  if (clientId) await clearPresenceClient(memberId, clientId)
  const online = await onlineMembers()
  return json({ ok: true, online })
}

/**
 * Deleted tasks stay in the table for the undo window. After that the record and
 * its stored files are removed for good.
 */
async function purgeExpiredDeletions() {
  const cutoff = new Date(Date.now() - UNDO_WINDOW_MS).toISOString()
  const rows = await dbAll<{ id: string; attachment_id: string | null }>(
    'SELECT id, attachment_id FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at < ?',
    cutoff,
  )

  for (const row of rows) {
    const fileIds = new Set<string>()
    if (row.attachment_id) fileIds.add(row.attachment_id)
    for (const submission of await taskSubmissions(row.id)) fileIds.add(submission.file_id)
    await dbRun('DELETE FROM tasks WHERE id = ?', row.id)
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
  await dbRun(
    'INSERT INTO files (id, name, type, size, owner_id, room_id, blob_path, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)',
    id,
    file.name,
    type,
    file.size,
    ownerId,
    roomId,
    new Date().toISOString(),
  )

  const attachment: TaskAttachment = {
    id,
    name: file.name,
    type,
    size: file.size,
    url: `/api/files/${id}`,
  }
  return { ok: true, file: attachment }
}

async function saveBlobUpload(
  pathname: string,
  name: string,
  ownerId: string,
  roomId: string | null,
): Promise<UploadResult> {
  if (!pathname.startsWith(`uploads/${ownerId}/`)) {
    return { ok: false, error: 'That upload does not belong to your account.' }
  }
  if (!name.trim() || name.length > 255) {
    return { ok: false, error: 'The file name is invalid.' }
  }

  const blobSdk = await import('@vercel/blob')
  let blob
  try {
    blob = await blobSdk.head(pathname)
  } catch (error) {
    if (error instanceof blobSdk.BlobNotFoundError) {
      return { ok: false, error: 'The uploaded file could not be found.' }
    }
    throw error
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    await blobSdk.del(pathname)
    return { ok: false, error: 'That file is larger than 8 MB. Pick a smaller one.' }
  }

  const id = newId('file')
  const type = blob.contentType || 'application/octet-stream'
  await dbRun(
    'INSERT INTO files (id, name, type, size, owner_id, room_id, blob_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    name,
    type,
    blob.size,
    ownerId,
    roomId,
    pathname,
    new Date().toISOString(),
  )
  return {
    ok: true,
    file: { id, name, type, size: blob.size, url: `/api/files/${id}` },
  }
}

async function prepareBlobUpload(request: Request, memberId: string | null) {
  if (!memberId) return fail('Sign in first.', 401)
  try {
    const { handleUpload } = await import('@vercel/blob/client')
    const body = (await request.json()) as HandleUploadBody
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith(`uploads/${memberId}/`)) {
          throw new Error('You can only upload files to your own account.')
        }
        return { addRandomSuffix: true, maximumSizeInBytes: MAX_UPLOAD_BYTES }
      },
    })
    return json(response)
  } catch (error) {
    console.error('[G-Lab] Blob client upload preparation failed', error)
    return fail('Could not prepare the cloud upload.', 400)
  }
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

  const account = await dbGet<{
    member_id: string
    password_hash: string
    salt: string
    name: string
  }>(
    `SELECT a.member_id, a.password_hash, a.salt, m.name
     FROM accounts a JOIN members m ON m.id = a.member_id
     WHERE lower(a.email) = ? OR lower(a.username) = ?`,
    identifier,
    identifier,
  )

  if (!account) return fail('We could not find that account.')
  if (!verifyPassword(password, account.salt, account.password_hash)) {
    recordFailure(key)
    return fail('Incorrect password. Please try again.')
  }

  attempts.delete(key)
  const token = await createSession(account.member_id)
  return json(
    {
      ok: true,
      message: `Welcome back, ${account.name}!`,
      state: await buildState(account.member_id),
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

  const duplicate = await dbGet(
    'SELECT 1 FROM accounts WHERE lower(email) = ? OR lower(username) = ?',
    email,
    username,
  )
  if (duplicate) return fail('That email or username is already registered.')

  const memberId = newId('member')
  const { salt, hash } = hashPassword(password)

  await dbTransaction(async () => {
    await dbRun(
      'INSERT INTO members (id, name, initials, color, role) VALUES (?, ?, ?, ?, ?)',
      memberId,
      name,
      makeInitials(name),
      await nextAvatarColor(),
      'Member',
    )
    await dbRun(
      'INSERT INTO accounts (id, member_id, email, username, password_hash, salt) VALUES (?, ?, ?, ?, ?, ?)',
      newId('acc'),
      memberId,
      email,
      username,
      hash,
      salt,
    )
  })

  const token = await createSession(memberId)
  await bumpVersion()
  return json(
    {
      ok: true,
      message: 'Account created — welcome to G-Lab!',
      state: await buildState(memberId),
    },
    200,
    { 'set-cookie': sessionCookie(token) },
  )
}

async function updateProfile(request: Request, memberId: string) {
  const current = await dbGet<{ name: string; bio: string; avatar_id: string | null }>(
    'SELECT name, bio, avatar_id FROM members WHERE id = ?',
    memberId,
  )
  if (!current) return fail('Member not found.', 404)

  const body = await readBody(request)
  const displayName =
    body?.displayName === undefined ? current.name : text(body.displayName).trim()
  const bio = body?.bio === undefined ? current.bio : text(body.bio).trim()
  if (displayName.length < 2) return fail('Display name needs at least 2 characters.')
  if (displayName.length > 40) return fail('Keep the display name under 40 characters.')
  if (bio.length > 160) return fail('Keep your bio under 160 characters.')

  const avatarId = typeof body?.avatarId === 'string' ? body.avatarId : ''
  if (avatarId) {
    const file = await fileById(avatarId)
    if (!file || file.owner_id !== memberId || file.room_id) {
      return fail('That profile photo could not be used.')
    }
    if (!file.type.startsWith('image/')) return fail('Profile photos must be images.')
    await dbRun(
      'UPDATE members SET name = ?, initials = ?, bio = ?, avatar_id = ? WHERE id = ?',
      displayName,
      makeInitials(displayName),
      bio,
      file.id,
      memberId,
    )
  } else {
    await dbRun(
      'UPDATE members SET name = ?, initials = ?, bio = ? WHERE id = ?',
      displayName,
      makeInitials(displayName),
      bio,
      memberId,
    )
  }

  // Replace, don't accumulate: the previous photo is unreachable once replaced.
  if (avatarId && current.avatar_id && current.avatar_id !== avatarId) {
    await deleteStoredFiles([current.avatar_id]).catch(() => {})
  }

  await bumpVersion()
  return okState(memberId, 'Profile updated')
}

async function updateRoomProfile(request: Request, memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) {
    return fail('Only the project leader can edit the group profile.', 403)
  }

  const body = await readBody(request)
  const title = body?.title === undefined ? room.title : text(body.title).trim()
  if (title.length < 2) return fail('Give the project a name first.')
  if (title.length > 80) return fail('Keep the project name under 80 characters.')
  const description =
    body?.description === undefined ? room.description : text(body.description).trim()
  if (description.length > 300) return fail('Keep the group description under 300 characters.')

  const iconId = typeof body?.iconId === 'string' ? body.iconId : ''
  let nextIconId = room.icon_id
  if (iconId) {
    const file = await fileById(iconId)
    if (!file || file.owner_id !== memberId || file.room_id) {
      return fail('That group icon could not be used.')
    }
    if (!file.type.startsWith('image/')) return fail('Group icons must be images.')
    nextIconId = file.id
    await dbRun('UPDATE files SET room_id = ? WHERE id = ?', roomId, file.id)
  }

  await dbRun(
    'UPDATE rooms SET title = ?, description = ?, icon_id = ? WHERE id = ?',
    title,
    description,
    nextIconId,
    roomId,
  )
  if (iconId && room.icon_id && room.icon_id !== nextIconId) {
    await deleteStoredFiles([room.icon_id]).catch(() => {})
  }
  await bumpVersion()
  return okState(memberId, 'Group details updated')
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

function dateOnly(value: unknown): string | null {
  return typeof value === 'string' && DATE_ONLY.test(value) ? value : null
}

async function createPersonalTask(request: Request, memberId: string) {
  const body = await readBody(request)
  const title = text(body?.title).trim()
  const description = text(body?.description).trim()
  const requestedColor = text(body?.color) || 'teal'
  const color = PERSONAL_TASK_COLORS.find((option) => option === requestedColor)
  if (title.length < 2) return fail('Give the task a title first.')
  if (title.length > 120) return fail('Keep the title under 120 characters.')
  if (description.length > 2000) return fail('Keep the description under 2,000 characters.')
  if (!color) {
    return fail('Choose a valid task color.')
  }

  const attachmentId = text(body?.attachmentFileId) || null
  if (attachmentId) {
    const file = await fileById(attachmentId)
    if (!file || file.owner_id !== memberId || file.room_id) {
      return fail('That attachment could not be used.')
    }
  }

  await dbRun(
    `INSERT INTO personal_tasks
       (id, member_id, title, description, color, due, done_at, attachment_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    newId('my-task'),
    memberId,
    title,
    description,
    color,
    dateOnly(body?.due),
    attachmentId,
    new Date().toISOString(),
  )
  await bumpVersion()
  return okState(memberId, 'Task added')
}

async function updatePersonalTask(request: Request, memberId: string, taskId: string) {
  const existing = await dbGet<{ title: string; due: string | null; done_at: string | null }>(
    'SELECT title, due, done_at FROM personal_tasks WHERE id = ? AND member_id = ?',
    taskId,
    memberId,
  )
  if (!existing) return fail('Task not found.', 404)

  const body = await readBody(request)
  const title = body?.title === undefined ? existing.title : text(body.title).trim()
  if (title.length < 2) return fail('Give the task a title first.')
  if (title.length > 120) return fail('Keep the title under 120 characters.')
  const due = body && 'due' in body ? dateOnly(body.due) : existing.due
  const done = body?.done === undefined ? Boolean(existing.done_at) : Boolean(body.done)

  await dbRun(
    'UPDATE personal_tasks SET title = ?, due = ?, done_at = ? WHERE id = ? AND member_id = ?',
    title,
    due,
    done ? (existing.done_at ?? new Date().toISOString()) : null,
    taskId,
    memberId,
  )
  await bumpVersion()
  const message = body?.done === true ? 'Task completed' : body?.done === false ? 'Task reopened' : 'Task updated'
  return okState(memberId, message)
}

async function deletePersonalTask(memberId: string, taskId: string) {
  const existing = await dbGet<{ attachment_id: string | null }>(
    'SELECT attachment_id FROM personal_tasks WHERE id = ? AND member_id = ?',
    taskId,
    memberId,
  )
  if (!existing) return fail('Task not found.', 404)
  await dbRun('DELETE FROM personal_tasks WHERE id = ? AND member_id = ?', taskId, memberId)
  if (existing.attachment_id) await deleteStoredFiles([existing.attachment_id])
  await bumpVersion()
  return okState(memberId, 'Task deleted')
}

async function requestReset(request: Request) {
  if (!DEV_PASSWORD_RESET_ENABLED) {
    return fail('Password reset is unavailable until email delivery is configured.', 503)
  }

  const body = await readBody(request)
  const identifier = text(body?.identifier).trim().toLowerCase()
  if (!identifier) return fail('Enter your email or username.')

  const account = await dbGet<{ member_id: string }>(
    'SELECT member_id FROM accounts WHERE lower(email) = ? OR lower(username) = ?',
    identifier,
    identifier,
  )
  if (!account) return fail('No account matches that email or username.')

  const code = await createResetCode(account.member_id)
  return json({
    ok: true,
    message: 'Reset code created. It expires in 15 minutes.',
    devCode: process.env.GLAB_DEV_RESET === '0' ? undefined : code,
  })
}

async function confirmReset(request: Request) {
  if (!DEV_PASSWORD_RESET_ENABLED) {
    return fail('Password reset is unavailable until email delivery is configured.', 503)
  }

  const body = await readBody(request)
  const identifier = text(body?.identifier).trim().toLowerCase()
  const code = text(body?.code).trim()
  const password = text(body?.password)

  const account = await dbGet<{ member_id: string }>(
    'SELECT member_id FROM accounts WHERE lower(email) = ? OR lower(username) = ?',
    identifier,
    identifier,
  )
  if (!account) return fail('No account matches that email or username.')
  if (!(await verifyResetCode(account.member_id, code))) {
    return fail('That reset code is invalid or has expired.')
  }
  if (password.length < 6) return fail('Password needs at least 6 characters.')

  await updatePassword(account.member_id, password)
  await clearResetCode(account.member_id)
  return json({ ok: true, message: 'Password updated — you can sign in now.' })
}

async function createRoom(request: Request, memberId: string) {
  const body = await readBody(request)
  const title = text(body?.title).trim()
  const description = text(body?.description).trim()
  if (!title) return fail('Give your project a title.')

  const count = await dbGet<{ count: number | string }>(
    'SELECT COUNT(*) AS count FROM room_members WHERE member_id = ?',
    memberId,
  )
  if (Number(count?.count ?? 0) >= 12) return fail('You have reached the room limit (12).')

  const roomId = newId('room')
  const code = await generateRoomCode()
  const tones = await dbGet<{ count: number | string }>('SELECT COUNT(*) AS count FROM rooms')

  await dbTransaction(async () => {
    await dbRun(
      `INSERT INTO rooms (id, title, description, code, tone, deadline, owner_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      roomId,
      title,
      description || 'No description yet.',
      code,
      TONES[Number(tones?.count ?? 0) % TONES.length],
      addDays(14),
      memberId,
      new Date().toISOString(),
    )
    await dbRun('INSERT INTO room_members (room_id, member_id) VALUES (?, ?)',
      roomId,
      memberId,
    )
    await addLog(
      memberId,
      roomId,
      `Created ${title}`,
      `Opened a new project room with code ${code}.`,
      'comment',
    )
  })

  await bumpVersion()
  return okState(memberId, 'Project room created!', { roomId })
}

async function joinRoom(request: Request, memberId: string) {
  const body = await readBody(request)
  const code = text(body?.code).trim().toUpperCase()
  if (!code) return fail('Enter a room code.')

  const room = await dbGet<RoomRow>('SELECT * FROM rooms WHERE upper(code) = ?', code)
  if (!room) return fail('No room matches that code.')

  if (!(await isRoomMember(room.id, memberId))) {
    await dbTransaction(async () => {
      await dbRun('INSERT INTO room_members (room_id, member_id) VALUES (?, ?)',
        room.id,
        memberId,
      )
      await addLog(
        memberId,
        room.id,
        `Joined ${room.title}`,
        `Entered the workspace with code ${room.code}.`,
        'comment',
      )
    })
    await bumpVersion()
  }

  return okState(memberId, `Joined ${room.title}`, { roomId: room.id })
}

async function removeRoom(memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)

  if (room.owner_id === memberId) {
    const fileIds = (await dbAll<{ id: string }>('SELECT id FROM files WHERE room_id = ?', roomId)).map(
      (row) => row.id,
    )
    await deleteStoredFiles(fileIds)
    await dbRun('DELETE FROM rooms WHERE id = ?', roomId)
    await bumpVersion()
    return okState(memberId, `${room.title} deleted`)
  }

  if (!canLeaveRoom(room.owner_id === memberId)) {
    return fail('The project leader must delete the room instead of leaving it.', 403)
  }

  await dbRun('DELETE FROM room_members WHERE room_id = ? AND member_id = ?',
    roomId,
    memberId,
  )
  await bumpVersion()
  return okState(memberId, `Left ${room.title}`)
}

async function removeRoomMember(
  request: Request,
  memberId: string,
  roomId: string,
  targetId: string,
) {
  const room = await memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) {
    return fail('Only the project leader can remove members.', 403)
  }
  if (targetId === room.owner_id) {
    return fail('The project leader cannot be removed.', 403)
  }
  if (!(await isRoomMember(roomId, targetId))) {
    return fail('That member is not in this room.', 404)
  }

  const body = await readBody(request)
  const mode = text(body?.taskAction) === 'delete' ? 'delete' : 'reassign'

  const rows = await dbAll<{
    id: string
    title: string
    description: string | null
    category: string
    priority: string
    points: number
    assignees: string
  }>(
    'SELECT id, title, description, category, priority, points, assignees FROM tasks WHERE room_id = ? AND deleted_at IS NULL',
    roomId,
  )
  const parsedRows = rows.map((row) => {
    let assignees: string[] = []
    try {
      assignees = JSON.parse(row.assignees) as string[]
    } catch {
      assignees = []
    }
    return { ...row, assignees }
  })
  const owned = parsedRows.filter((row) => row.assignees.includes(targetId))

  const targetName = await memberName(targetId)
  const remaining = (
    await dbAll<{ member_id: string }>(
      'SELECT member_id FROM room_members WHERE room_id = ? AND member_id <> ?',
      roomId,
      targetId,
    )
  ).map((row) => row.member_id)

  let assignments: TaskAssignment[] | null = null
  let assignedByAi = false

  if (mode === 'reassign' && owned.length > 0 && remaining.length > 0) {
    const memberRows = await dbAll<{ id: string; name: string; role: string }>(
      `SELECT id, name, role FROM members WHERE id IN (${remaining.map(() => '?').join(', ')})`,
      ...remaining,
    )
    const workload = new Map<string, number>(remaining.map((id) => [id, 0]))
    const ownedIds = new Set(owned.map((task) => task.id))
    for (const task of parsedRows) {
      if (ownedIds.has(task.id)) continue
      for (const id of task.assignees) {
        if (workload.has(id)) workload.set(id, (workload.get(id) ?? 0) + task.points)
      }
    }
    const members = remaining.map((id) => {
      const row = memberRows.find((member) => member.id === id)
      return {
        id,
        name: row?.name ?? 'Member',
        role: row?.role ?? 'Member',
        workload: workload.get(id) ?? 0,
      }
    })

    if (geminiConfigured() && allowAiRequest(memberId)) {
      try {
        const plan = await generateReassignmentPlan({
          roomTitle: room.title,
          roomDescription: room.description,
          deadline: room.deadline,
          members,
          tasks: owned.map((task) => ({
            id: task.id,
            title: task.title,
            description: task.description ?? '',
            category: task.category,
            priority: task.priority,
            points: task.points,
          })),
        })
        assignments = plan.assignments
        assignedByAi = true
      } catch (error) {
        console.error('[G-Lab] Gemini handover failed, balancing locally', error)
      }
    }

    if (!assignments) {
      // Deterministic fallback: important, heavy tasks first, always to the
      // member with the smallest running workload.
      const running = new Map(members.map((member) => [member.id, member.workload]))
      const order = [...owned].sort(
        (a, b) =>
          PRIORITIES.indexOf(a.priority as Priority) -
            PRIORITIES.indexOf(b.priority as Priority) || b.points - a.points,
      )
      assignments = order.map((task) => {
        const chosen = [...members].sort(
          (a, b) => (running.get(a.id) ?? 0) - (running.get(b.id) ?? 0),
        )[0]
        if (!chosen) return { taskId: task.id, assigneeIds: [] }
        running.set(chosen.id, (running.get(chosen.id) ?? 0) + task.points)
        return { taskId: task.id, assigneeIds: [chosen.id] }
      })
    }
  }

  const taskCount = `${owned.length} task${owned.length === 1 ? '' : 's'}`
  const now = new Date().toISOString()

  await dbTransaction(async () => {
    for (const task of owned) {
      if (mode === 'delete') {
        await dbRun('UPDATE tasks SET deleted_at = ? WHERE id = ?', now, task.id)
        continue
      }
      const assigned = assignments?.find((entry) => entry.taskId === task.id)?.assigneeIds ?? []
      // Only this member's tasks change; co-assignees keep their slot.
      const next = Array.from(
        new Set([...task.assignees.filter((id) => id !== targetId), ...assigned]),
      )
      if (next.length > 0) {
        await dbRun('UPDATE tasks SET assignees = ? WHERE id = ?', JSON.stringify(next), task.id)
      }
    }

    await dbRun('DELETE FROM room_members WHERE room_id = ? AND member_id = ?', roomId, targetId)
    await addLog(
      memberId,
      roomId,
      `Removed ${targetName}`,
      mode === 'delete'
        ? `Deleted ${taskCount} assigned to them when they were removed from ${room.title}.`
        : `Handed over ${taskCount} to the remaining team${assignedByAi ? ' with Gemini' : ' by balanced workload'} after they left ${room.title}.`,
      'progress',
    )
  })

  await bumpVersion()
  return okState(
    memberId,
    mode === 'delete'
      ? `${targetName} removed · ${taskCount} deleted`
      : `${targetName} removed · ${taskCount} handed over${assignedByAi ? ' by Gemini' : ''}`,
  )
}

async function createTask(request: Request, memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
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

  const roomMembers = (await dbAll<{ member_id: string }>(
    'SELECT member_id FROM room_members WHERE room_id = ?',
    roomId,
  )).map((row) => row.member_id)
  const requested = Array.isArray(body?.assignees)
    ? (body.assignees as unknown[]).filter(
        (value): value is string => typeof value === 'string' && roomMembers.includes(value),
      )
    : []
  const assignees = requested.length ? Array.from(new Set(requested)) : [memberId]

  const attachmentId = text(body?.attachmentFileId)
  if (attachmentId) {
    const file = await fileById(attachmentId)
    if (!file || file.owner_id !== memberId || file.room_id) {
      return fail('That attachment could not be used.')
    }
  }

  const taskId = newId('task')
  await dbTransaction(async () => {
    await dbRun(
      `INSERT INTO tasks (id, room_id, title, description, category, priority, assignees, due, points, status, completed_at, created_at, revision, attachment_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', NULL, ?, NULL, ?)`,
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
      await dbRun('UPDATE files SET room_id = ? WHERE id = ?', roomId, attachmentId)
    }
    await addLog(
      memberId,
      roomId,
      `Created ${title}`,
      `Added a new work item to the ${room.title} To-do column.`,
      'comment',
    )
  })

  await bumpVersion()
  return okState(memberId, '1 task added to To-do')
}

async function updateTask(request: Request, memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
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
    const roomMembers = (await dbAll<{ member_id: string }>(
      'SELECT member_id FROM room_members WHERE room_id = ?',
      task.room_id,
    )).map((row) => row.member_id)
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

  await dbRun(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`, ...values, taskId)
  await bumpVersion()
  return okState(memberId, 'Task updated')
}

async function deleteTask(memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const assignees = await taskAssignees(taskId)
  const submissions = await taskSubmissions(taskId)
  const allowed = permissions.deleteTask({
    isLeader: room.owner_id === memberId,
    isAssignee: assignees.includes(memberId),
    status: task.status,
    hasSubmission: submissions.length > 0,
  })
  if (!allowed) return fail('You can only delete tasks assigned to you.', 403)

  const deletedAt = new Date().toISOString()
  await dbRun('UPDATE tasks SET deleted_at = ? WHERE id = ?', deletedAt, taskId)
  await addLog(
    memberId,
    task.room_id,
    `Deleted ${task.title}`,
    `Removed the task from the ${room.title} board. Undo is available for 10 minutes.`,
    'progress',
  )
  await bumpVersion()

  return okState(memberId, `${task.title} deleted`, {
    undo: {
      taskId,
      title: task.title,
      expiresAt: new Date(Date.parse(deletedAt) + UNDO_WINDOW_MS).toISOString(),
    },
  })
}

async function restoreTask(memberId: string, taskId: string) {
  const row = await dbGet<{
    id: string
    room_id: string
    title: string
    deleted_at: string | null
  }>('SELECT id, room_id, title, deleted_at FROM tasks WHERE id = ?', taskId)
  if (!row) return fail('Task not found.', 404)
  const room = await memberRoom(row.room_id, memberId)
  if (!room) return fail('Task not found.', 404)
  if (!row.deleted_at) return fail('This task is already on the board.')

  const deletedAt = Date.parse(row.deleted_at)
  if (Number.isNaN(deletedAt) || Date.now() - deletedAt > UNDO_WINDOW_MS) {
    await purgeExpiredDeletions()
    return fail('The undo window for this task has passed.', 410)
  }

  await dbRun('UPDATE tasks SET deleted_at = NULL WHERE id = ?', taskId)
  await addLog(memberId, row.room_id, `Restored ${row.title}`, 'Put the task back on the board.', 'progress')
  await bumpVersion()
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
  const assignees = await taskAssignees(task.id)
  const hasSubmission = (await taskSubmissions(task.id)).length > 0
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

  await dbRun('UPDATE tasks SET status = ?, completed_at = ? WHERE id = ?',
    nextStatus,
    nextStatus === 'done' ? new Date().toISOString() : null,
    task.id,
  )

  if (task.status === 'done') {
    await addLog(
      memberId,
      task.room_id,
      `Reopened ${task.title}`,
      `Moved the approved task back to ${STATUS_LABEL[nextStatus]} in ${room.title}.`,
      'progress',
    )
    await bumpVersion()
    return okState(memberId, `Moved ${task.title} back to ${STATUS_LABEL[nextStatus]}`)
  }

  if (nextStatus === 'approval') {
    await addLog(
      memberId,
      task.room_id,
      `Submitted ${task.title} for approval`,
      'The task is now waiting for the Project Leader to review it.',
      'progress',
    )
    await notifyLeader(room, memberId, {
      kind: 'submitted',
      title: `${task.title} needs your approval`,
      body: `${await memberName(memberId)} submitted this task in ${room.title}.`,
      taskId: task.id,
    })
    await bumpVersion()
    return okState(memberId, `${task.title} submitted for approval`)
  }

  if (nextStatus === 'done') {
    await addLog(
      memberId,
      task.room_id,
      `Approved ${task.title}`,
      `Approved the submitted work in ${room.title}.`,
      'done',
    )
    await notifyAssignees(task.id, memberId, {
      kind: 'approved',
      roomId: room.id,
      title: `${task.title} was approved`,
      body: `${await memberName(memberId)} approved your work in ${room.title}.`,
    })
    await bumpVersion()
    return okState(memberId, `Approved ${task.title}`)
  }

  const reopened = task.status === 'approval'
  await addLog(
    memberId,
    task.room_id,
    `Moved ${task.title} to ${STATUS_LABEL[nextStatus]}`,
    `${reopened ? 'Sent the task back' : 'Updated the task status'} in ${room.title}.`,
    'progress',
  )
  await bumpVersion()
  return okState(
    memberId,
    reopened
      ? `Sent ${task.title} back to ${STATUS_LABEL[nextStatus]}`
      : `Moved ${task.title} to ${STATUS_LABEL[nextStatus]}`,
  )
}

async function setTaskStatus(request: Request, memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const body = await readBody(request)
  const nextStatus = text(body?.status) as Status
  if (!STATUS_ORDER.includes(nextStatus)) return fail('Pick a valid column.')
  if (nextStatus === task.status) return okState(memberId)
  return changeTaskStatus(memberId, task, room, nextStatus)
}

async function moveTask(request: Request, memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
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
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  if (task.status === 'approval') return okState(memberId, `${task.title} submitted for approval`)
  if (task.status === 'done') return fail('This task is already approved.')

  const allowed = permissions.submitForApproval({
    isLeader: room.owner_id === memberId,
    isAssignee: (await taskAssignees(taskId)).includes(memberId),
    status: task.status,
    hasSubmission: (await taskSubmissions(taskId)).length > 0,
  })
  if (!allowed) {
    if (!(await taskSubmissions(taskId)).length) {
      return fail('Attach your completed work before submitting for approval.')
    }
    return fail('Only the project leader or an assignee can submit this task.', 403)
  }

  await dbRun("UPDATE tasks SET status = 'approval', completed_at = NULL WHERE id = ?", taskId)
  await addLog(
    memberId,
    task.room_id,
    `Submitted ${task.title} for approval`,
    'The task is now waiting for the Project Leader to review it.',
    'progress',
  )
  await notifyLeader(room, memberId, {
    kind: 'submitted',
    title: `${task.title} needs your approval`,
    body: `${await memberName(memberId)} submitted this task in ${room.title}.`,
    taskId,
  })
  await bumpVersion()
  return okState(memberId, `${task.title} submitted for approval`)
}

async function requestRevision(request: Request, memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const allowed = permissions.requestRevision({
    isLeader: room.owner_id === memberId,
    isAssignee: (await taskAssignees(taskId)).includes(memberId),
    status: task.status,
    hasSubmission: (await taskSubmissions(taskId)).length > 0,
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
  await dbTransaction(async () => {
    await dbRun(
      "UPDATE tasks SET status = 'progress', completed_at = NULL, revision = ? WHERE id = ?",
      revision,
      taskId,
    )
    await dbRun('INSERT INTO revisions (id, task_id, note, by, at) VALUES (?, ?, ?, ?, ?)',
      newId('rev'),
      taskId,
      note,
      memberId,
      at,
    )
  })
  await addLog(memberId, task.room_id, `Requested revision on ${task.title}`, note, 'progress')
  await notifyAssignees(taskId, memberId, {
    kind: 'revision',
    roomId: room.id,
    title: `Revision requested on ${task.title}`,
    body: `${await memberName(memberId)}: ${note}`,
  })
  await bumpVersion()
  return okState(memberId, `Revision requested for ${task.title}`)
}

async function submitWork(request: Request, memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const permitted = permissions.attachWork({
    isLeader: room.owner_id === memberId,
    isAssignee: (await taskAssignees(taskId)).includes(memberId),
    status: task.status,
    hasSubmission: (await taskSubmissions(taskId)).length > 0,
  })
  if (!permitted) {
    if (task.status === 'approval' || task.status === 'done') {
      return fail('This task can no longer receive new work.')
    }
    return fail('Only the assignee can attach work to this task.', 403)
  }

  let saved: UploadResult
  if (process.env.VERCEL) {
    const body = await readBody(request)
    const pathname = text(body?.pathname)
    const name = text(body?.name)
    if (!pathname || !name) return fail('Pick a file to attach.')
    saved = await saveBlobUpload(pathname, name, memberId, task.room_id)
  } else {
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) return fail('Pick a file to attach.')
    saved = await saveUpload(file, memberId, task.room_id)
  }
  if (!saved.ok) return fail(saved.error, 413)

  await dbTransaction(async () => {
    await dbRun(
      'INSERT INTO submissions (id, task_id, member_id, file_id, at) VALUES (?, ?, ?, ?, ?)',
      newId('sub'),
      taskId,
      memberId,
      saved.file.id,
      new Date().toISOString(),
    )
    await addLog(
      memberId,
      task.room_id,
      `Attached work to ${task.title}`,
      `Uploaded ${saved.file.name} as task evidence.`,
      'comment',
    )
  })

  await bumpVersion()
  return okState(memberId, `${saved.file.name} attached`)
}

async function removeSubmission(memberId: string, taskId: string, submissionId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  const row = await dbGet<{ id: string; file_id: string; member_id: string }>(
    'SELECT id, file_id, member_id FROM submissions WHERE id = ? AND task_id = ?',
    submissionId,
    taskId,
  )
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

  const file = await fileById(row.file_id)
  await dbTransaction(async () => {
    await dbRun('DELETE FROM submissions WHERE id = ?', submissionId)
    await addLog(
      memberId,
      task.room_id,
      `Removed a file from ${task.title}`,
      `${file?.name ?? 'A file'} was removed before approval.`,
      'comment',
    )
  })
  await deleteStoredFiles([row.file_id])
  await bumpVersion()
  return okState(memberId, `${file?.name ?? 'File'} removed`)
}

async function uploadFile(request: Request, memberId: string) {
  if (process.env.VERCEL) {
    const body = await readBody(request)
    const pathname = text(body?.pathname)
    const name = text(body?.name)
    if (!pathname || !name) return fail('Pick a file to upload.')
    const saved = await saveBlobUpload(pathname, name, memberId, null)
    if (!saved.ok) return fail(saved.error, 413)
    return json({ ok: true, file: saved.file })
  }
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return fail('Pick a file to upload.')

  const saved = await saveUpload(file, memberId, null)
  if (!saved.ok) return fail(saved.error, 413)

  return json({ ok: true, file: saved.file })
}

async function serveFile(memberId: string | null, fileId: string) {
  const file = await fileById(fileId)
  if (!file) return fail('File not found.', 404)

  let allowed = file.room_id
    ? Boolean(memberId && (await isRoomMember(file.room_id, memberId)))
    : file.owner_id === memberId
  if (!allowed && memberId) {
    allowed = Boolean(await dbGet('SELECT 1 FROM members WHERE avatar_id = ?', file.id))
  }
  if (!allowed && memberId) {
    allowed = Boolean(
      await dbGet(
        `SELECT 1 FROM direct_messages
         WHERE attachment_id = ? AND (member_id = ? OR recipient_id = ?)`,
        file.id,
        memberId,
        memberId,
      ),
    )
  }
  if (!allowed) return fail('You do not have access to this file.', 403)

  const inline = /^image\/|^video\/|^application\/pdf$/.test(file.type)
  const disposition = `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(
    file.name,
  )}`

  const headers = {
    'content-type': file.type,
    'content-disposition': disposition,
    'cache-control': 'private, max-age=60',
    'x-content-type-options': 'nosniff',
  }
  if (file.blob_path) {
    const { get } = await import('@vercel/blob')
    const blob = await get(file.blob_path, { access: 'private' })
    if (!blob) return fail('File is missing from storage.', 404)
    return new Response(blob.stream, { headers })
  }

  const stored = Bun.file(join(UPLOAD_DIR, file.id))
  if (!(await stored.exists())) return fail('File is missing from storage.', 404)
  return new Response(stored, {
    headers,
  })
}

async function addComment(request: Request, memberId: string, taskId: string) {
  const task = await taskById(taskId)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)
  if (!(await isRoomMember(task.room_id, memberId)) || !canComment(true)) {
    return fail('Only room members can comment on this task.', 403)
  }

  const body = await readBody(request)
  const message = text(body?.body).trim()
  if (!message) return fail('Write a comment first.')
  if (message.length > 600) return fail('Keep the comment under 600 characters.')

  const at = new Date().toISOString()
  await dbTransaction(async () => {
    await dbRun(
      'INSERT INTO comments (id, task_id, member_id, body, at) VALUES (?, ?, ?, ?, ?)',
      newId('comment'),
      taskId,
      memberId,
      message,
      at,
    )
    await addLog(memberId, task.room_id, `Commented on ${task.title}`, message, 'comment')
  })

  const recipients = new Set([room.owner_id, ...(await taskAssignees(taskId))])
  recipients.delete(memberId)
  for (const recipient of recipients) {
    await notifyMember(recipient, {
      kind: 'comment',
      title: `New comment on ${task.title}`,
      body: `${await memberName(memberId)}: ${message}`,
      roomId: room.id,
      taskId,
    })
  }

  await bumpVersion()
  return okState(memberId, 'Comment posted')
}

async function removeComment(memberId: string, commentId: string) {
  const row = await dbGet<{ id: string; task_id: string; member_id: string }>(
    'SELECT id, task_id, member_id FROM comments WHERE id = ?',
    commentId,
  )
  if (!row) return fail('Comment not found.', 404)
  const task = await taskById(row.task_id)
  if (!task) return fail('Task not found.', 404)
  const room = await memberRoom(task.room_id, memberId)
  if (!room) return fail('Task not found.', 404)

  if (!canDeleteComment(room.owner_id === memberId, row.member_id === memberId)) {
    return fail('You can only delete your own comments.', 403)
  }

  await dbRun('DELETE FROM comments WHERE id = ?', commentId)
  await addLog(memberId, task.room_id, `Removed a comment on ${task.title}`, 'A comment was deleted.', 'comment')
  await bumpVersion()
  return okState(memberId, 'Comment deleted')
}

async function markNotificationsRead(request: Request, memberId: string) {
  const body = await readBody(request)
  const ids = Array.isArray(body?.ids)
    ? (body.ids as unknown[]).filter((value): value is string => typeof value === 'string')
    : []
  const now = new Date().toISOString()

  if (ids.length) {
    await dbTransaction(async () => {
      for (const id of ids) {
        await dbRun(
          'UPDATE notifications SET read_at = ? WHERE id = ? AND member_id = ? AND read_at IS NULL',
          now,
          id,
          memberId,
        )
      }
    })
  } else {
    await dbRun(
      'UPDATE notifications SET read_at = ? WHERE member_id = ? AND read_at IS NULL',
      now,
      memberId,
    )
  }

  await bumpVersion()
  return okState(memberId, ids.length ? 'Notification marked as read' : 'Notifications cleared')
}

async function sendRoomMessage(request: Request, memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)

  const body = await readBody(request)
  const message = text(body?.body).trim()
  const attachment = await chatAttachment(memberId, body?.attachmentId)
  if (!attachment.ok) return fail(attachment.error)
  if (!message && !attachment.id) return fail('Write a message or attach a file first.')
  if (message.length > 500) return fail('Keep messages under 500 characters.')

  await dbRun(
    'INSERT INTO room_messages (id, room_id, member_id, body, attachment_id, at) VALUES (?, ?, ?, ?, ?, ?)',
    newId('message'),
    roomId,
    memberId,
    message,
    attachment.id,
    new Date().toISOString(),
  )
  if (attachment.id) {
    await dbRun('UPDATE files SET room_id = ? WHERE id = ? AND owner_id = ?', roomId, attachment.id, memberId)
  }
  await bumpVersion()
  return okState(memberId, 'Message sent')
}

async function chatAttachment(memberId: string, value: unknown) {
  const id = text(value).trim()
  if (!id) return { ok: true as const, id: null }
  const file = await dbGet<{ id: string; owner_id: string; type: string }>(
    'SELECT id, owner_id, type FROM files WHERE id = ?',
    id,
  )
  if (!file || file.owner_id !== memberId) {
    return { ok: false as const, error: 'That attachment does not belong to you.' }
  }
  if (!/^(image|video)\//.test(file.type)) {
    return { ok: false as const, error: 'Only images and videos can be sent in chat.' }
  }
  return { ok: true as const, id: file.id }
}

async function sendDirectMessage(request: Request, memberId: string, recipientId: string) {
  if (recipientId === memberId) return fail('You cannot send a direct message to yourself.')
  const recipient = await dbGet('SELECT 1 FROM members WHERE id = ?', recipientId)
  if (!recipient) return fail('Member not found.', 404)

  const body = await readBody(request)
  const message = text(body?.body).trim()
  const attachment = await chatAttachment(memberId, body?.attachmentId)
  if (!attachment.ok) return fail(attachment.error)
  if (!message && !attachment.id) return fail('Write a message or attach a file first.')
  if (message.length > 500) return fail('Keep messages under 500 characters.')

  await dbRun(
    `INSERT INTO direct_messages
       (id, member_id, recipient_id, body, attachment_id, at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    newId('dm'),
    memberId,
    recipientId,
    message,
    attachment.id,
    new Date().toISOString(),
  )
  await bumpVersion()
  return okState(memberId, 'Message sent')
}

async function importRoomData(request: Request, memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) return fail('Only the project leader can import tasks.', 403)

  const body = await readBody(request)
  const rows = Array.isArray(body?.tasks) ? (body.tasks as unknown[]) : null
  if (!rows) return fail('This backup file has no task list.')
  if (rows.length === 0) return fail('The backup file has no tasks to import.')
  if (rows.length > 200) return fail('Import at most 200 tasks at a time.')

  const people = await dbAll<{ id: string; name: string }>(
    `SELECT m.id, m.name FROM room_members rm
     JOIN members m ON m.id = rm.member_id WHERE rm.room_id = ?`,
    roomId,
  )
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

  await dbTransaction(async () => {
    for (const task of prepared) {
      await dbRun(
        `INSERT INTO tasks (id, room_id, title, description, category, priority, assignees,
          due, points, status, completed_at, created_at, revision, attachment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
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
        await dbRun(
          'INSERT INTO comments (id, task_id, member_id, body, at) VALUES (?, ?, ?, ?, ?)',
          newId('comment'),
          task.id,
          comment.author,
          comment.body,
          comment.at,
        )
      }
      for (const revision of task.revisions) {
        await dbRun('INSERT INTO revisions (id, task_id, note, by, at) VALUES (?, ?, ?, ?, ?)',
          newId('rev'),
          task.id,
          revision.note,
          revision.by,
          revision.at,
        )
      }
    }
    await addLog(
      memberId,
      roomId,
      `Imported ${prepared.length} tasks`,
      `Restored a JSON backup into ${room.title}.`,
      'comment',
    )
  })

  await bumpVersion()
  return okState(
    memberId,
    `${prepared.length} task${prepared.length === 1 ? '' : 's'} imported`,
  )
}

async function resetRoomData(memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) {
    return fail('Only the project leader can reset this room.', 403)
  }

  const fileIds = (await dbAll<{ id: string }>(
    'SELECT id FROM files WHERE room_id = ?',
    roomId,
  )).map((row) => row.id)

  await dbTransaction(async () => {
    await dbRun('DELETE FROM tasks WHERE room_id = ?', roomId)
    await addLog(
      memberId,
      roomId,
      `Reset ${room.title}`,
      'Every task, submission and comment was cleared from the room.',
      'progress',
    )
  })

  await deleteStoredFiles(fileIds)
  await bumpVersion()
  return okState(memberId, `${room.title} data reset`)
}

/** Shared Gemini context builder for splitting tasks and drafting a single to-do. */
async function planRoomTasks(
  memberId: string,
  roomId: string,
  notes: string,
  count: number,
  sourceTask?: SplitSourceTask,
) {
  const room = await roomById(roomId)
  if (!room) throw new GeminiPlanError('Room not found.', 404)

  const state = await buildState(memberId)
  const roomState = state.rooms.find((item) => item.id === roomId)
  if (!roomState) throw new GeminiPlanError('Room not found.', 404)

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

  return generateTaskPlan({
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
    sourceTask,
  })
}

/** Breaks one existing task into smaller tasks; never invents work from context. */
async function splitExistingTask(request: Request, memberId: string, taskId: string) {
  const row = await dbGet<{
    id: string
    room_id: string
    title: string
    description: string | null
    category: string
    priority: string
    points: number
  }>(
    'SELECT id, room_id, title, description, category, priority, points FROM tasks WHERE id = ? AND deleted_at IS NULL',
    taskId,
  )
  if (!row) return fail('Task not found.', 404)

  const room = await memberRoom(row.room_id, memberId)
  if (!room) return fail('Room not found.', 404)
  if (room.owner_id !== memberId) {
    return fail('Only the project leader can split tasks.', 403)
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
  const count = Math.min(6, Math.max(2, Math.round(num(body?.count) ?? 3)))

  try {
    const plan = await planRoomTasks(memberId, row.room_id, '', count, {
      title: row.title,
      description: row.description ?? '',
      category: row.category,
      priority: row.priority,
      points: row.points,
    })
    return json({ ok: true, model: plan.model, tasks: plan.tasks })
  } catch (error) {
    if (error instanceof GeminiPlanError) {
      return fail(error.message, error.status)
    }
    console.error('[G-Lab] Gemini task split failed', error)
    return fail('Could not split that task with Gemini right now.', 502)
  }
}

async function splitTasksWithAi(request: Request, memberId: string, roomId: string) {
  const room = await memberRoom(roomId, memberId)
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

  try {
    const plan = await planRoomTasks(memberId, roomId, notes, count)
    return json({ ok: true, model: plan.model, tasks: plan.tasks })
  } catch (error) {
    if (error instanceof GeminiPlanError) {
      return fail(error.message, error.status)
    }
    console.error('[G-Lab] Gemini planning failed', error)
    return fail('Could not generate tasks with Gemini right now.', 502)
  }
}

export async function handleRequest(request: Request): Promise<Response> {
  try {
      const url = new URL(request.url)
      const path = url.pathname
      const method = request.method
      const memberId = await sessionMember(request)

      if (method === 'GET' && path === '/api/health') {
        return json({ ok: true })
      }

      if (method === 'POST' && path === '/api/auth/signin') return signIn(request)
      if (method === 'POST' && path === '/api/auth/signup') return signUp(request)
      if (method === 'POST' && path === '/api/auth/signout') {
        await destroySession(request)
        return json(
          { ok: true, state: await buildState(null) },
          200,
          { 'set-cookie': clearedSessionCookie() },
        )
      }
      if (method === 'POST' && path === '/api/auth/reset/request') return requestReset(request)
      if (method === 'POST' && path === '/api/auth/reset/confirm') return confirmReset(request)

      if (method === 'GET' && path === '/api/state') {
        return json({ ok: true, state: await buildState(memberId) })
      }

      if (method === 'GET' && path === '/api/events') {
        if (!memberId) return fail('Sign in first.', 401)
        return eventStream(
          request,
          memberId,
          new URL(request.url).searchParams.get('clientId') ?? '',
        )
      }

      if (method === 'POST' && path === '/api/presence') {
        if (!memberId) return fail('Sign in first.', 401)
        return presencePing(request, memberId)
      }

      if (method === 'POST' && path === '/api/presence/leave') {
        if (!memberId) return fail('Sign in first.', 401)
        return presenceLeave(request, memberId)
      }

      if (method === 'POST' && path === '/api/blob/upload') {
        return prepareBlobUpload(request, memberId)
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
      if (method === 'PATCH' && path === '/api/profile') {
        return updateProfile(request, memberId)
      }
      if (method === 'POST' && path === '/api/notifications/read') {
        return markNotificationsRead(request, memberId)
      }

      if (method === 'POST' && path === '/api/my-tasks') {
        return createPersonalTask(request, memberId)
      }

      const myTask = path.match(/^\/api\/my-tasks\/([A-Za-z0-9-]+)$/)
      if (myTask && method === 'PATCH') return updatePersonalTask(request, memberId, myTask[1])
      if (myTask && method === 'DELETE') return deletePersonalTask(memberId, myTask[1])

      const commentDelete = path.match(/^\/api\/comments\/([A-Za-z0-9-]+)$/)
      if (method === 'DELETE' && commentDelete) {
        return removeComment(memberId, commentDelete[1])
      }

      const roomDelete = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)$/)
      if (method === 'DELETE' && roomDelete) {
        return removeRoom(memberId, roomDelete[1])
      }

      const roomMember = path.match(
        /^\/api\/rooms\/([A-Za-z0-9-]+)\/members\/([A-Za-z0-9-]+)$/,
      )
      if (method === 'DELETE' && roomMember) {
        return removeRoomMember(request, memberId, roomMember[1], roomMember[2])
      }

      const roomTasks = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/tasks$/)
      if (method === 'POST' && roomTasks) {
        return createTask(request, memberId, roomTasks[1])
      }

      const roomMessages = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/messages$/)
      if (method === 'POST' && roomMessages) {
        return sendRoomMessage(request, memberId, roomMessages[1])
      }

      const roomProfile = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/profile$/)
      if (method === 'PATCH' && roomProfile) {
        return updateRoomProfile(request, memberId, roomProfile[1])
      }

      const directMessages = path.match(/^\/api\/dms\/([A-Za-z0-9-]+)\/messages$/)
      if (method === 'POST' && directMessages) {
        return sendDirectMessage(request, memberId, directMessages[1])
      }

      const roomAi = path.match(/^\/api\/rooms\/([A-Za-z0-9-]+)\/ai\/split$/)
      if (method === 'POST' && roomAi) {
        return splitTasksWithAi(request, memberId, roomAi[1])
      }

      const taskAiSplit = path.match(/^\/api\/tasks\/([A-Za-z0-9-]+)\/ai\/split$/)
      if (method === 'POST' && taskAiSplit) {
        return splitExistingTask(request, memberId, taskAiSplit[1])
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
}

if (import.meta.main) {
  const server = Bun.serve({
    port: PORT,
    hostname: '127.0.0.1',
    // SSE heartbeats are 20s apart; the default 10s idle timeout would drop them.
    idleTimeout: 60,
    fetch: handleRequest,
  })
  console.log(`[G-Lab] API listening on http://127.0.0.1:${server.port}`)
}
