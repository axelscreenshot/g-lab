import type { Category, Member, Priority, Room, Status, Task } from '../types'

export interface RoomBackupTask {
  title: string
  description?: string
  category: Category
  priority: Priority
  points: number
  due: string
  status: Status
  createdAt?: string
  completedAt?: string
  /** Names rather than ids so a backup can be restored on another device. */
  assignees: string[]
  comments?: { author: string; body: string; at: string }[]
  revisions?: { note: string; by: string; at: string }[]
}

export interface RoomBackup {
  format: 'glab-room'
  version: 1
  exportedAt: string
  room: { title: string; description: string; deadline: string }
  tasks: RoomBackupTask[]
}

function nameOf(members: Member[], id: string): string {
  return members.find((member) => member.id === id)?.name ?? 'Member'
}

function backupTask(task: Task, members: Member[]): RoomBackupTask {
  return {
    title: task.title,
    description: task.description,
    category: task.category,
    priority: task.priority,
    points: task.points,
    due: task.due,
    status: task.status,
    createdAt: task.createdAt,
    completedAt: task.completedAt,
    assignees: task.assignees.map((id) => nameOf(members, id)),
    comments: (task.comments ?? []).map((comment) => ({
      author: nameOf(members, comment.memberId),
      body: comment.body,
      at: comment.at,
    })),
    revisions: (task.revisions ?? []).map((revision) => ({
      note: revision.note,
      by: nameOf(members, revision.by),
      at: revision.at,
    })),
  }
}

export function buildRoomBackup(room: Room, members: Member[]): RoomBackup {
  return {
    format: 'glab-room',
    version: 1,
    exportedAt: new Date().toISOString(),
    room: {
      title: room.title,
      description: room.description,
      deadline: room.deadline,
    },
    tasks: room.tasks.map((task) => backupTask(task, members)),
  }
}

export function roomBackupJson(room: Room, members: Member[]): string {
  return JSON.stringify(buildRoomBackup(room, members), null, 2)
}

export function parseRoomBackup(raw: string): { ok: true; tasks: RoomBackupTask[] } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'That file is not a G-Lab room backup.' }
  }
  const data = parsed as Partial<RoomBackup>
  if (data.format !== 'glab-room') {
    return { ok: false, error: 'That JSON is not a G-Lab room backup.' }
  }
  if (!Array.isArray(data.tasks)) {
    return { ok: false, error: 'The backup has no task list.' }
  }
  return { ok: true, tasks: data.tasks as RoomBackupTask[] }
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          value += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        value += character
      }
      continue
    }
    if (character === '"') quoted = true
    else if (character === ',') {
      row.push(value)
      value = ''
    } else if (character === '\n') {
      row.push(value)
      rows.push(row)
      row = []
      value = ''
    } else if (character !== '\r') value += character
  }
  if (value.length || row.length) {
    row.push(value)
    rows.push(row)
  }
  return rows
}

const STATUS_FROM_TEXT: Record<string, Status> = {
  'to-do': 'todo',
  todo: 'todo',
  'in progress': 'progress',
  progress: 'progress',
  'waiting for approval': 'approval',
  approval: 'approval',
  done: 'done',
}

function priorityFromText(value: string): Priority {
  const normalized = value.trim().toLowerCase()
  if (normalized === 'high') return 'high'
  if (normalized === 'low') return 'low'
  return 'med'
}

function categoryFromText(value: string): Category {
  const normalized = value.trim().toUpperCase() as Category
  return ['DOCS', 'CODE', 'DESIGN', 'SLIDES', 'OTHER'].includes(normalized)
    ? normalized
    : 'OTHER'
}

/** CSV import accepts the column layout produced by roomCsv. */
export function parseCsvBackup(
  raw: string,
): { ok: true; tasks: RoomBackupTask[] } | { ok: false; error: string } {
  const rows = splitCsv(raw).filter((row) => row.some((cell) => cell.trim() !== ''))
  if (rows.length < 2) return { ok: false, error: 'That CSV has no task rows.' }

  const header = rows[0].map((cell) => cell.trim().toLowerCase())
  const column = (name: string) => header.indexOf(name)
  const titleIndex = column('title')
  if (titleIndex === -1) return { ok: false, error: 'The CSV needs a Title column.' }

  const cell = (row: string[], name: string) => {
    const index = column(name)
    return index === -1 ? '' : (row[index] ?? '').trim()
  }

  const tasks: RoomBackupTask[] = []
  for (const row of rows.slice(1)) {
    const title = row[titleIndex]?.trim() ?? ''
    if (!title) continue
    const statusText = cell(row, 'status').toLowerCase()
    const due = cell(row, 'due')
    const points = Number(cell(row, 'points'))

    tasks.push({
      title: title.slice(0, 90),
      description: cell(row, 'description').slice(0, 300),
      category: categoryFromText(cell(row, 'category')),
      priority: priorityFromText(cell(row, 'priority')),
      points: Number.isFinite(points) ? Math.min(10, Math.max(1, Math.round(points))) : 2,
      due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : new Date().toISOString().slice(0, 10),
      status: STATUS_FROM_TEXT[statusText] ?? 'todo',
      createdAt: cell(row, 'created') || undefined,
      assignees: cell(row, 'assignees')
        .split(';')
        .map((name) => name.trim())
        .filter(Boolean),
    })
  }

  if (tasks.length === 0) return { ok: false, error: 'That CSV has no titled tasks.' }
  return { ok: true, tasks }
}

function csvCell(value: string | number): string {
  const string = String(value)
  return /[",\n]/.test(string) ? `"${string.replace(/"/g, '""')}"` : string
}

const STATUS_TEXT: Record<Status, string> = {
  todo: 'To-do',
  progress: 'In progress',
  approval: 'Waiting for approval',
  done: 'Done',
}

export function roomCsv(room: Room, members: Member[]): string {
  const header = [
    'Title',
    'Status',
    'Priority',
    'Category',
    'Points',
    'Assignees',
    'Due',
    'Created',
    'Description',
  ]
  const rows = room.tasks.map((task) =>
    [
      task.title,
      STATUS_TEXT[task.status],
      task.priority,
      task.category,
      task.points,
      task.assignees.map((id) => nameOf(members, id)).join('; '),
      task.due,
      task.createdAt ?? '',
      task.description ?? '',
    ]
      .map(csvCell)
      .join(','),
  )
  return [header.join(','), ...rows].join('\r\n')
}

/** Browser download for a text export; no server round-trip needed. */
export function downloadTextFile(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function safeFileSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return slug || 'glab-room'
}
