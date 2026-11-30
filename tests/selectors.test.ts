import { describe, expect, test } from 'bun:test'
import type { Member, Room, Task } from '../src/types'
import { contribution, roomProgress, taskRecap, workload } from '../src/lib/selectors'

const members: Member[] = [
  { id: 'a', name: 'A', initials: 'AA', color: 'bg-teal-600', role: 'Lead' },
  { id: 'b', name: 'B', initials: 'BB', color: 'bg-sky-500', role: 'Member' },
  { id: 'c', name: 'C', initials: 'CC', color: 'bg-rose-500', role: 'Member' },
]

function task(id: string, status: Task['status'], assignees: string[]): Task {
  return {
    id,
    title: id,
    category: 'DOCS',
    priority: 'med',
    assignees,
    due: '2026-12-01',
    points: 2,
    status,
  }
}

function room(tasks: Task[]): Room {
  return {
    id: 'room',
    title: 'Room',
    description: '',
    code: 'GLAB-TEST',
    tone: 'teal',
    deadline: '2026-12-31',
    ownerId: 'a',
    memberIds: ['a', 'b', 'c'],
    tasks,
    createdAt: '2026-11-01T00:00:00.000Z',
  }
}

describe('contribution percentages', () => {
  test('never exceed 100% when tasks have several assignees', () => {
    const value = contribution(
      room([
        task('1', 'done', ['a', 'b']),
        task('2', 'done', ['a', 'b', 'c']),
        task('3', 'done', ['c']),
      ]),
      members,
    )
    const total = value.rows.reduce((sum, row) => sum + row.pct, 0)
    expect(total).toBe(100)
    expect(value.rows.every((row) => row.pct >= 0 && row.pct <= 100)).toBe(true)
  })

  test('is all zero before any task is done', () => {
    const value = contribution(room([task('1', 'progress', ['a'])]), members)
    expect(value.rows.every((row) => row.pct === 0)).toBe(true)
  })
})

describe('task recap', () => {
  test('lists incomplete tasks by status and then by due date', () => {
    const value = taskRecap(
      room([
        { ...task('late', 'progress', ['a']), title: 'Late task', due: '2026-12-09' },
        { ...task('early', 'progress', ['b']), title: 'Early task', due: '2026-12-02' },
        { ...task('done', 'done', ['c']), title: 'Finished task' },
      ]),
      members,
    )
    expect(value.indexOf('Early task')).toBeLessThan(value.indexOf('Late task'))
    expect(value).not.toContain('Finished task')
  })
})

describe('progress and workload', () => {
  test('caps completion at 100% and ignores soft-deleted tasks upstream', () => {
    const value = roomProgress(room([task('1', 'done', ['a']), task('2', 'done', ['b'])]))
    expect(value.pct).toBe(100)
    expect(value.done).toBe(2)
  })

  test('keeps completed tasks in the workload', () => {
    const value = workload(
      room([task('1', 'done', ['a']), task('2', 'progress', ['b']), task('3', 'todo', ['b'])]),
      members,
    )
    expect(value.totalPoints).toBe(6)
    expect(value.rows.find((row) => row.member.id === 'a')?.points).toBe(2)
    expect(value.rows.find((row) => row.member.id === 'b')?.points).toBe(4)
  })

  test('excludes unassigned tasks from the total and the ideal average', () => {
    const assignedOnly = workload(room([task('1', 'todo', ['a'])]), members)
    const withUnassigned = workload(
      room([task('1', 'todo', ['a']), task('2', 'todo', [])]),
      members,
    )
    expect(withUnassigned.totalPoints).toBe(2)
    expect(withUnassigned.ideal).toBe(assignedOnly.ideal)
    expect(withUnassigned.rows.find((row) => row.member.id === 'c')?.points).toBe(0)
  })

  test('derives the total and ideal from points credited to each member', () => {
    const value = workload(room([task('1', 'todo', ['a', 'b'])]), members)
    expect(value.totalPoints).toBe(4)
    expect(value.ideal).toBeCloseTo(4 / 3)
    expect(value.rows.map((row) => row.points)).toEqual([2, 2, 0])
    expect(value.totalPoints).toBe(value.rows.reduce((sum, row) => sum + row.points, 0))
  })

  test('does not drop when a task moves from progress to done', () => {
    const before = workload(room([task('1', 'progress', ['a'])]), members)
    const after = workload(room([task('1', 'done', ['a'])]), members)
    expect(after.rows.find((row) => row.member.id === 'a')?.points).toBe(
      before.rows.find((row) => row.member.id === 'a')?.points,
    )
    expect(after.ideal).toBe(before.ideal)
  })
})
