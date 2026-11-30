import { describe, expect, test } from 'bun:test'
import type { Member, Room, Task } from '../src/types'
import { parseCsvBackup, roomCsv } from '../src/lib/backup'

const members: Member[] = [
  { id: 'a', name: 'Rafael, Jr.', initials: 'RF', color: 'bg-teal-600', role: 'Lead' },
  { id: 'b', name: 'Yosua', initials: 'YS', color: 'bg-sky-500', role: 'Member' },
]

function task(overrides: Partial<Task>): Task {
  return {
    id: 'task-1',
    title: 'Draft report',
    category: 'DOCS',
    priority: 'med',
    assignees: ['a'],
    due: '2026-12-10',
    points: 3,
    status: 'progress',
    createdAt: '2026-11-20T10:00:00.000Z',
    ...overrides,
  }
}

const room: Room = {
  id: 'room',
  title: 'Room',
  description: '',
  code: 'GLAB-TEST',
  tone: 'teal',
  deadline: '2026-12-31',
  ownerId: 'a',
  memberIds: ['a', 'b'],
  tasks: [
    task({ id: '1', title: 'Draft report', description: 'Include "quoted" text, and commas' }),
    task({
      id: '2',
      title: 'Review slides',
      status: 'done',
      assignees: ['a', 'b'],
      due: '2026-12-12',
    }),
  ],
  createdAt: '2026-11-01T00:00:00.000Z',
}

describe('CSV backup', () => {
  test('exports and re-imports titles, status and assignees', () => {
    const csv = roomCsv(room, members)
    const parsed = parseCsvBackup(csv)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    expect(parsed.tasks).toHaveLength(2)
    expect(parsed.tasks[0].title).toBe('Draft report')
    expect(parsed.tasks[0].description).toBe('Include "quoted" text, and commas')
    expect(parsed.tasks[0].status).toBe('progress')
    expect(parsed.tasks[0].assignees).toEqual(['Rafael, Jr.'])
    expect(parsed.tasks[1].status).toBe('done')
    expect(parsed.tasks[1].assignees).toEqual(['Rafael, Jr.', 'Yosua'])
  })

  test('rejects a sheet without a title column', () => {
    const parsed = parseCsvBackup('Name,Status\nDraft,To-do')
    expect(parsed.ok).toBe(false)
  })
})
