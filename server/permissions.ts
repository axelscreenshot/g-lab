import type { Status } from '../src/types'

/**
 * Single source of truth for who may do what inside a project room.
 *
 * | Action                     | Project leader | Room member            |
 * | -------------------------- | -------------- | ---------------------- |
 * | Create / join a room       | yes            | yes                    |
 * | Add a task                 | yes            | no                     |
 * | Edit task fields           | yes            | no (read-only)         |
 * | Delete a task              | any task       | tasks assigned to them |
 * | Attach / submit work       | yes            | when assigned          |
 * | Move forward to In progress| yes            | yes                    |
 * | Send for approval          | yes            | when assigned          |
 * | Approve or reopen a task   | yes            | no                     |
 * | Request a revision         | yes            | no                     |
 * | Comment on a task          | yes            | yes                    |
 * | Delete a comment           | any comment    | own comments only      |
 * | Remove a submitted file    | any file       | own files, until sent  |
 * | Delete the room            | yes            | no                     |
 * | Leave the room             | no (delete)    | yes                    |
 *
 * The HTTP layer calls these helpers before every mutation, and the UI mirrors
 * them so a member never sees an action the server would reject.
 */

export interface TaskContext {
  isLeader: boolean
  isAssignee: boolean
  status: Status
  hasSubmission: boolean
}

type Check = (context: TaskContext) => boolean

export const permissions = {
  addTask: (({ isLeader }) => isLeader) as Check,
  editTask: (({ isLeader }) => isLeader) as Check,
  deleteTask: (({ isLeader, isAssignee }) => isLeader || isAssignee) as Check,
  attachWork: (({ isLeader, isAssignee, status }) =>
    (isLeader || isAssignee) && (status === 'todo' || status === 'progress')) as Check,
  submitForApproval: (({ isLeader, isAssignee, status, hasSubmission }) =>
    (isLeader || isAssignee) && status === 'progress' && hasSubmission) as Check,
  approve: (({ isLeader, status }) => isLeader && status === 'approval') as Check,
  requestRevision: (({ isLeader, status }) => isLeader && status === 'approval') as Check,
} as const

export function canComment(isRoomMember: boolean): boolean {
  return isRoomMember
}

export function canDeleteComment(isLeader: boolean, isAuthor: boolean): boolean {
  return isLeader || isAuthor
}

/** Attached work stays editable until the task is sent for approval. */
export function canDeleteSubmission(
  isLeader: boolean,
  isAuthor: boolean,
  status: Status,
): boolean {
  return (isLeader || isAuthor) && (status === 'todo' || status === 'progress')
}

export function canDeleteRoom(isLeader: boolean): boolean {
  return isLeader
}

export function canLeaveRoom(isLeader: boolean): boolean {
  return !isLeader
}

export function canSetTaskStatus(context: TaskContext, nextStatus: Status): boolean {
  if (nextStatus === context.status) return true
  // Only the leader approves submitted work, and only from the approval queue.
  if (nextStatus === 'done') return context.isLeader && context.status === 'approval'
  if (nextStatus === 'approval') {
    return (
      (context.isLeader || context.isAssignee) &&
      context.status === 'progress' &&
      context.hasSubmission
    )
  }
  // Reopening approved or submitted work is a leader decision.
  if (context.status === 'approval' || context.status === 'done') return context.isLeader
  return context.isLeader || context.isAssignee
}

export function canMoveTask(
  context: TaskContext,
  direction: -1 | 1,
  nextStatus: Status,
): boolean {
  // Backwards moves are only for the assignee who is actively working, plus the leader.
  if (direction === -1) {
    if (context.status === 'approval' || context.status === 'done') return context.isLeader
    return context.isLeader || context.isAssignee
  }
  if (nextStatus === 'approval') return permissions.submitForApproval({ ...context, hasSubmission: true })
  if (nextStatus === 'done') return permissions.approve(context)
  // Reopening a done task or moving a to-do forward.
  if (context.status === 'done') return context.isLeader
  return context.isLeader || context.isAssignee
}
