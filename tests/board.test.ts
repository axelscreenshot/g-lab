import { describe, expect, test } from 'bun:test'
import type { Member } from '../src/types'
import { balanceAssigneeIds } from '../src/lib/board'

const members: Member[] = [
  { id: 'a', name: 'A', initials: 'AA', color: 'bg-teal-600', role: 'Lead' },
  { id: 'b', name: 'B', initials: 'BB', color: 'bg-sky-500', role: 'Member' },
  { id: 'c', name: 'C', initials: 'CC', color: 'bg-rose-500', role: 'Member' },
]

describe('workload balancing', () => {
  test('accounts for fixed workload before assigning tasks', () => {
    const assignments = balanceAssigneeIds(
      [
        { assignees: ['a'], points: 4 },
        { assignees: ['a'], points: 2 },
      ],
      members,
      [{ assignees: ['a'], points: 5 }],
    )

    expect(assignments).toEqual([['b'], ['c']])
  })

  test('preserves the number of people assigned to collaborative tasks', () => {
    const assignments = balanceAssigneeIds(
      [
        { assignees: ['a', 'b'], points: 1 },
        { assignees: ['a'], points: 3 },
      ],
      members,
    )

    expect(assignments).toEqual([['b', 'c'], ['a']])
  })
})
