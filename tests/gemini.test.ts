import { describe, expect, test } from 'bun:test'
import { normalizeTasks, type TaskPlanInput } from '../server/gemini'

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
