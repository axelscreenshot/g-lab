import type { Member, Priority, Task } from '../types'

export type BoardSort = 'board' | 'due' | 'priority' | 'newest'

export interface BoardFilters {
  query: string
  /** member id, 'unassigned' or 'all' */
  assignee: string
  priority: Priority | 'all'
  sort: BoardSort
}

export const DEFAULT_FILTERS: BoardFilters = {
  query: '',
  assignee: 'all',
  priority: 'all',
  sort: 'board',
}

const PRIORITY_WEIGHT: Record<Priority, number> = { high: 0, med: 1, low: 2 }

export function filtersActive(filters: BoardFilters): boolean {
  return (
    filters.query.trim() !== '' ||
    filters.assignee !== 'all' ||
    filters.priority !== 'all' ||
    filters.sort !== 'board'
  )
}

/** Search, filters and sorting shared by the board and its result count. */
export function filterAndSortTasks(
  tasks: Task[],
  members: Member[],
  filters: BoardFilters,
): Task[] {
  const needle = filters.query.trim().toLowerCase()
  const byId = new Map(members.map((member) => [member.id, member]))

  const result = tasks.filter((task) => {
    if (filters.priority !== 'all' && task.priority !== filters.priority) return false
    if (filters.assignee === 'unassigned' && task.assignees.length > 0) return false
    if (
      filters.assignee !== 'all' &&
      filters.assignee !== 'unassigned' &&
      !task.assignees.includes(filters.assignee)
    ) {
      return false
    }
    if (!needle) return true

    const names = task.assignees
      .map((id) => byId.get(id)?.name ?? '')
      .join(' ')
      .toLowerCase()
    return (
      task.title.toLowerCase().includes(needle) ||
      (task.description ?? '').toLowerCase().includes(needle) ||
      names.includes(needle)
    )
  })

  if (filters.sort === 'board') return result
  return [...result].sort((a, b) => {
    if (filters.sort === 'due') return a.due.localeCompare(b.due)
    if (filters.sort === 'priority') {
      return PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]
    }
    return (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
  })
}

type AssignmentWork = Pick<Task, 'assignees' | 'points'>

/** Greedily assign the largest tasks to the currently least-loaded members. */
export function balanceAssigneeIds(
  tasks: AssignmentWork[],
  members: Member[],
  fixedTasks: AssignmentWork[] = [],
): string[][] {
  const memberIds = members.map((member) => member.id)
  if (memberIds.length === 0) return tasks.map((task) => task.assignees)

  const memberIdSet = new Set(memberIds)
  const loads = new Map<string, number>(memberIds.map((id) => [id, 0]))

  for (const task of fixedTasks) {
    for (const assigneeId of task.assignees) {
      if (memberIdSet.has(assigneeId)) {
        loads.set(assigneeId, (loads.get(assigneeId) ?? 0) + task.points)
      }
    }
  }

  const assignments = new Array<string[]>(tasks.length)
  const ordered = tasks
    .map((task, index) => ({ task, index }))
    .sort((a, b) => b.task.points - a.task.points || a.index - b.index)

  for (const { task, index } of ordered) {
    const assignedCount = new Set(task.assignees.filter((id) => memberIdSet.has(id))).size
    const count = Math.min(memberIds.length, Math.max(1, assignedCount))
    const selected = [...memberIds]
      .sort((a, b) => (loads.get(a) ?? 0) - (loads.get(b) ?? 0))
      .slice(0, count)

    assignments[index] = selected
    for (const assigneeId of selected) {
      loads.set(assigneeId, (loads.get(assigneeId) ?? 0) + task.points)
    }
  }

  return assignments
}

