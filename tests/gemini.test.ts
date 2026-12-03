import { describe, expect, test } from 'bun:test'
import {
  normalizeAssignments,
  normalizeTasks,
  type ReassignmentInput,
  type TaskPlanInput,
} from '../server/gemini'

const input: TaskPlanInput = {
  roomTitle: 'Campus App',
  roomDescription: 'Build an event app.',
  deadline: '2026-12-20',
  today: '2026-11-30',
  ownerId: 'lead',
  members: [
    { id: 'lead', name: 'Lead', role: 'Project lead' },
    { id: 'designer', name: 'Designer', role: 'Design' },
    { id: 'developer', name: 'Developer', role: 'Development' },
  ],
  existingTasks: [],
  notes: '',
  count: 2,
}

function rawTask(assigneeIds: unknown) {
  return {
    title: 'Build the event detail view',
    description: 'Implement and review the detail view.',
    category: 'CODE',
    priority: 'med',
    points: 3,
    assigneeIds,
    due: '2026-12-10',
  }
}

describe('Gemini task assignees', () => {
  test('keeps multiple valid assignees on one task', () => {
    const [task] = normalizeTasks([rawTask(['designer', 'developer'])], input)

    expect(task.assigneeIds).toEqual(['designer', 'developer'])
  })

  test('removes unknown and duplicate ids and falls back to the leader if none remain', () => {
    const [validTask] = normalizeTasks(
      [rawTask(['designer', 'designer', 'not-a-member'])],
      input,
    )
    const [fallbackTask] = normalizeTasks([rawTask(['not-a-member'])], input)

    expect(validTask.assigneeIds).toEqual(['designer'])
    expect(fallbackTask.assigneeIds).toEqual(['lead'])
  })
})

describe('Gemini removal handover', () => {
  const handover: ReassignmentInput = {
    roomTitle: 'Campus App',
    roomDescription: 'Build an event app.',
    deadline: '2026-12-20',
    members: [
      { id: 'lead', name: 'Lead', role: 'Project lead', workload: 4 },
      { id: 'developer', name: 'Developer', role: 'Development', workload: 9 },
    ],
    tasks: [
      {
        id: 'task-a',
        title: 'Write the survey report',
        description: 'Summarise findings.',
        category: 'DOCS',
        priority: 'high',
        points: 4,
      },
      {
        id: 'task-b',
        title: 'Polish the dashboard',
        description: '',
        category: 'CODE',
        priority: 'low',
        points: 2,
      },
    ],
  }

  test('keeps valid ids and assigns every unhandled task to the least loaded member', () => {
    const [first, second] = normalizeAssignments(
      [{ taskId: 'task-a', assigneeIds: ['developer', 'ghost'] }],
      handover,
    )

    expect(first).toEqual({ taskId: 'task-a', assigneeIds: ['developer'] })
    // task-b was missing from the AI reply, so the least loaded member takes it.
    expect(second).toEqual({ taskId: 'task-b', assigneeIds: ['lead'] })
  })

  test('never leaves a task without an owner', () => {
    const assignments = normalizeAssignments(undefined, handover)

    expect(assignments.every((entry) => entry.assigneeIds.length === 1)).toBe(true)
  })
})
