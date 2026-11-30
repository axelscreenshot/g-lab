import type { Status } from '../types'

/**
 * UI mirror of server/permissions.ts. Keep both in step: the server is the
 * authority, these helpers only decide which buttons a member sees.
 */

export function canEditTask(isLeader: boolean, memberId?: string | null): boolean {
  return Boolean(memberId && isLeader)
}

/** Mirrors server canSetTaskStatus for drag & drop and bulk moves. */
export function canSetTaskStatus(
  isLeader: boolean,
  isAssignee: boolean,
  status: Status,
  nextStatus: Status,
  hasSubmission: boolean,
): boolean {
  if (nextStatus === status) return true
  if (nextStatus === 'done') return isLeader && status === 'approval'
  if (nextStatus === 'approval') {
    return (isLeader || isAssignee) && status === 'progress' && hasSubmission
  }
  if (status === 'approval' || status === 'done') return isLeader
  return isLeader || isAssignee
}

export function canDeleteTask(
  isLeader: boolean,
  assignees: string[],
  memberId?: string | null,
): boolean {
  return Boolean(memberId && (isLeader || assignees.includes(memberId)))
}

export function canSubmitWork(
  isLeader: boolean,
  assignees: string[],
  memberId: string | null | undefined,
  status: Status,
): boolean {
  return Boolean(
    memberId && (isLeader || assignees.includes(memberId)) && status === 'progress',
  )
}

export function canApprove(isLeader: boolean, status: Status): boolean {
  return isLeader && status === 'approval'
}

export function canDeleteComment(
  isLeader: boolean,
  authorId: string,
  memberId?: string | null,
): boolean {
  return Boolean(memberId && (isLeader || authorId === memberId))
}

/** Files can be removed until the task is sent for approval. */
export function canDeleteSubmission(
  isLeader: boolean,
  authorId: string,
  memberId: string | null | undefined,
  status: Status,
): boolean {
  return Boolean(
    memberId &&
      (isLeader || authorId === memberId) &&
      (status === 'todo' || status === 'progress'),
  )
}
