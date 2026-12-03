import type { AiTaskProposal, Member } from '../types'
import { balanceAssigneeIds } from './board'

/** Drops ids that are not room members and never leaves a proposal unassigned. */
export function normalizeProposals(
  proposals: AiTaskProposal[],
  memberIds: string[],
  fallbackAssigneeId: string,
): AiTaskProposal[] {
  const members = new Set(memberIds)

  return proposals.map((proposal) => {
    const legacy = proposal as AiTaskProposal & { assigneeId?: unknown }
    const candidates = Array.isArray(legacy.assigneeIds)
      ? legacy.assigneeIds
      : typeof legacy.assigneeId === 'string'
        ? [legacy.assigneeId]
        : []
    const assigneeIds = [
      ...new Set(
        candidates.filter((id): id is string => typeof id === 'string' && members.has(id)),
      ),
    ]

    return {
      ...proposal,
      assigneeIds: assigneeIds.length > 0 ? assigneeIds : [fallbackAssigneeId],
    }
  })
}

export function toggleProposalAssignee(
  proposals: AiTaskProposal[],
  index: number,
  memberId: string,
): AiTaskProposal[] {
  return proposals.map((proposal, itemIndex) => {
    if (itemIndex !== index) return proposal
    const assigneeIds = proposal.assigneeIds.includes(memberId)
      ? proposal.assigneeIds.filter((id) => id !== memberId)
      : [...proposal.assigneeIds, memberId]
    return { ...proposal, assigneeIds }
  })
}

/** Shapes reviewed proposals into the drafts the store creates on the board. */
export function toTaskDrafts(proposals: AiTaskProposal[]) {
  return proposals.map((proposal) => ({
    title: proposal.title,
    description: proposal.description,
    category: proposal.category,
    priority: proposal.priority,
    points: proposal.points,
    assignees: proposal.assigneeIds,
    due: proposal.due,
  }))
}

export function balanceProposals(
  proposals: AiTaskProposal[],
  members: Member[],
  existingTasks: Array<{ assignees: string[]; points: number }>,
): AiTaskProposal[] {
  const assignments = balanceAssigneeIds(
    proposals.map((proposal) => ({
      assignees: proposal.assigneeIds,
      points: proposal.points,
    })),
    members,
    existingTasks.map((task) => ({ assignees: task.assignees, points: task.points })),
  )

  return proposals.map((proposal, index) => ({
    ...proposal,
    assigneeIds: assignments[index],
  }))
}
