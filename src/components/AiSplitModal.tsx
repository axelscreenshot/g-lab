import { useState, type FormEvent } from 'react'
import { ArrowLeft, Calendar, Check, Loader2, RefreshCw, Scale, Sparkles } from 'lucide-react'
import type { AiTaskProposal, Room } from '../types'
import { useStore } from '../lib/store'
import { api } from '../lib/api'
import { PRIORITY_META } from '../lib/selectors'
import { formatShort } from '../lib/date'
import { balanceAssigneeIds } from '../lib/board'
import { ConfirmDialog } from '../notifications'
import { Avatar, Modal } from './ui'

function normalizeProposal(
  proposal: AiTaskProposal,
  roomMemberIds: string[],
  fallbackAssigneeId: string,
): AiTaskProposal {
  const legacyProposal = proposal as AiTaskProposal & { assigneeId?: unknown }
  const candidates = Array.isArray(legacyProposal.assigneeIds)
    ? legacyProposal.assigneeIds
    : typeof legacyProposal.assigneeId === 'string'
      ? [legacyProposal.assigneeId]
      : []
  const memberIds = new Set(roomMemberIds)
  const assigneeIds = [
    ...new Set(candidates.filter((id): id is string => typeof id === 'string' && memberIds.has(id))),
  ]

  return {
    ...proposal,
    assigneeIds: assigneeIds.length > 0 ? assigneeIds : [fallbackAssigneeId],
  }
}

export function AiSplitModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state, addTasks, updateTask, notify } = useStore()
  const [notes, setNotes] = useState('')
  const [count, setCount] = useState(5)
  const [proposals, setProposals] = useState<AiTaskProposal[] | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [balancingExisting, setBalancingExisting] = useState(false)
  const [confirmExistingBalance, setConfirmExistingBalance] = useState(false)
  const [error, setError] = useState('')
  const [model, setModel] = useState('')

  const roomMembers = room.memberIds
    .map((id) => state.members.find((member) => member.id === id))
    .filter((member): member is (typeof state.members)[number] => Boolean(member))
  const eligibleExistingTasks = room.tasks.filter(
    (task) => task.status === 'todo' && (task.submissions?.length ?? 0) === 0,
  )

  async function generate(event?: FormEvent) {
    event?.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api.splitTasks(room.id, { notes, count })
      if (!result.ok || !Array.isArray(result.tasks) || result.tasks.length === 0) {
        setError(result.error ?? 'Gemini did not return any tasks. Try again.')
        return
      }
      const nextProposals = result.tasks.map((proposal) =>
        normalizeProposal(proposal, room.memberIds, room.ownerId),
      )
      setProposals(nextProposals)
      setModel(result.model ?? 'Gemini')
      setSelected(new Set(nextProposals.map((_, index) => index)))
    } catch {
      setError('Could not reach Gemini. Check the server and try again.')
    } finally {
      setBusy(false)
    }
  }

  function toggle(index: number) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  function toggleProposalAssignee(proposalIndex: number, memberId: string) {
    const proposal = proposals?.[proposalIndex]
    if (!proposal) return

    const assigneeIds = proposal.assigneeIds.includes(memberId)
      ? proposal.assigneeIds.filter((id) => id !== memberId)
      : [...proposal.assigneeIds, memberId]
    if (assigneeIds.length === 0) {
      setError('Each task needs at least one assignee.')
      return
    }

    setError('')
    setProposals((current) =>
      current?.map((item, index) =>
        index === proposalIndex ? { ...item, assigneeIds } : item,
      ) ?? null,
    )
  }

  function balanceProposalAssignments() {
    if (!proposals) return
    const assignments = balanceAssigneeIds(
      proposals.map((proposal) => ({
        assignees: proposal.assigneeIds,
        points: proposal.points,
      })),
      roomMembers,
      room.tasks.map((task) => ({ assignees: task.assignees, points: task.points })),
    )
    setProposals((current) =>
      current?.map((proposal, index) => ({
        ...proposal,
        assigneeIds: assignments[index],
      })) ?? null,
    )
    setError('')
    notify('Balanced the AI task assignments against the current room workload.')
  }

  async function balanceExistingAssignments() {
    if (balancingExisting || eligibleExistingTasks.length === 0) return
    setBalancingExisting(true)
    const eligibleIds = new Set(eligibleExistingTasks.map((task) => task.id))
    const fixedTasks = room.tasks.filter((task) => !eligibleIds.has(task.id))
    const assignments = balanceAssigneeIds(
      eligibleExistingTasks.map((task) => ({
        assignees: task.assignees,
        points: task.points,
      })),
      roomMembers,
      fixedTasks.map((task) => ({ assignees: task.assignees, points: task.points })),
    )
    let updated = 0
    let failed = 0

    for (const [index, task] of eligibleExistingTasks.entries()) {
      const assignees = assignments[index]
      if (
        task.assignees.length === assignees.length &&
        task.assignees.every((id) => assignees.includes(id))
      ) {
        continue
      }

      const result = await updateTask(task.id, { assignees })
      if (result.ok) updated += 1
      else failed += 1
    }

    setBalancingExisting(false)
    if (failed > 0) {
      notify(`Balanced ${updated} tasks, but ${failed} assignments could not be updated.`)
    } else if (updated > 0) {
      notify(`Balanced assignments for ${updated} To-do tasks.`)
    } else {
      notify('The existing To-do workload is already balanced.')
    }
  }

  async function addSelected() {
    if (!proposals || adding) return
    const chosen = proposals.filter((_, index) => selected.has(index))
    if (!chosen.length) {
      setError('Select at least one task to add.')
      return
    }

    setError('')
    setAdding(true)
    const result = await addTasks(
      room.id,
      chosen.map((proposal) => ({
        title: proposal.title,
        description: proposal.description,
        category: proposal.category,
        priority: proposal.priority,
        points: proposal.points,
        assignees: proposal.assigneeIds,
        due: proposal.due,
      })),
    )
    setAdding(false)

    if (!result.ok) {
      // The store reports how many tasks were added before the failure. Closing
      // here avoids creating duplicates if the leader retries the same batch.
      if (result.added > 0) {
        onClose()
        return
      }
      setError(result.error ?? 'Could not add the selected tasks.')
      return
    }

    onClose()
  }

  const step = proposals ? 1 : 0

  return (
    <>
    <Modal
      title="AI-Assisted Task Split"
      subtitle="Gemini drafts a balanced plan from your project context."
      onClose={onClose}
      width="xl"
      bodyClassName="px-0 py-0"
      footer={
        proposals ? (
          <>
            <button
              type="button"
              onClick={() => {
                setProposals(null)
                setSelected(new Set())
                setError('')
              }}
              className="secondary-btn mr-auto"
            >
              <ArrowLeft size={13} />
              Back
            </button>
            <button
              type="button"
              onClick={() => void addSelected()}
              disabled={adding || selected.size === 0}
              className="primary-btn"
            >
              {adding ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {adding
                ? 'Adding…'
                : `Add ${selected.size} task${selected.size === 1 ? '' : 's'} to board`}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setConfirmExistingBalance(true)}
              disabled={balancingExisting || eligibleExistingTasks.length === 0}
              className="secondary-btn mr-auto"
            >
              {balancingExisting ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Scale size={14} />
              )}
              {balancingExisting ? 'Balancing…' : 'Balance existing workload'}
            </button>
            <button type="button" onClick={onClose} className="secondary-btn">
              Cancel
            </button>
            <button
              type="submit"
              form="ai-split-form"
              disabled={busy}
              className="primary-btn"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {busy ? 'Asking Gemini…' : 'Generate with Gemini'}
            </button>
          </>
        )
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-100 bg-teal-50/60 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center bg-white text-teal-600 shadow-sm">
            <Sparkles size={16} />
          </span>
          <div>
            <p className="text-xs font-bold text-slate-900">G-Lab Intelligence</p>
            <p className="text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">
              Gemini-powered planning
            </p>
          </div>
        </div>
        <span
          className={`flex items-center gap-1.5 border px-2 py-1 text-[11px] font-bold uppercase tracking-[.1em] ${
            proposals
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-slate-300 bg-white text-slate-500'
          }`}
        >
          <span className={`size-1.5 ${proposals ? 'bg-emerald-500' : 'bg-slate-400'}`} />
          {proposals ? model : 'Gemini ready'}
        </span>
      </div>

      <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
        {['Add context', 'Review & add'].map((label, index) => (
          <div key={label} className="flex flex-1 items-center gap-2">
            <span
              className={`grid size-5 shrink-0 place-items-center text-[11px] font-bold ${
                index <= step ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'
              }`}
            >
              {index + 1}
            </span>
            <span
              className={`text-xs font-semibold ${
                index <= step ? 'text-slate-700' : 'text-slate-400'
              }`}
            >
              {label}
            </span>
            {index < 1 && <span className="hidden flex-1 border-t border-slate-200 sm:block" />}
          </div>
        ))}
      </div>

      {proposals ? (
        <div className="space-y-4 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-800">
                {proposals.length} suggested task{proposals.length === 1 ? '' : 's'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Review, balance, and edit assignees before adding tasks to the board.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={balanceProposalAssignments}
                className="secondary-btn"
              >
                <Scale size={12} />
                Balance workload
              </button>
              <button
                type="button"
                onClick={() => void generate()}
                disabled={busy}
                className="secondary-btn"
              >
                <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
                {busy ? 'Regenerating…' : 'Regenerate'}
              </button>
            </div>
          </div>

          <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
            {proposals.map((proposal, index) => {
              const assignees = state.members.filter((member) =>
                proposal.assigneeIds.includes(member.id),
              )
              const priority = PRIORITY_META[proposal.priority]
              const checked = selected.has(index)
              return (
                <div
                  key={`${proposal.title}-${index}`}
                  className={`flex items-start gap-3 border p-3 transition ${
                    checked
                      ? 'border-teal-300 bg-teal-50/40'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${proposal.title} to add`}
                    checked={checked}
                    onChange={() => toggle(index)}
                    className="mt-0.5 size-3.5 accent-teal-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-[12px] font-bold text-slate-800">{proposal.title}</span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {assignees.map((assignee) => assignee.name).join(', ')}
                      </span>
                    </span>
                    {proposal.description && (
                      <span className="mt-1 block text-[11px] leading-relaxed text-slate-500">
                        {proposal.description}
                      </span>
                    )}
                    <span className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold tracking-[.06em] text-slate-500">
                        {proposal.category}
                      </span>
                      <span className={`flex items-center gap-1 text-[10px] font-bold ${priority.text}`}>
                        <span className={`size-1.5 ${priority.dot}`} />
                        {priority.label}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {proposal.points} pts
                      </span>
                      <span className="flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                        <Calendar size={9} />
                        {formatShort(proposal.due)}
                      </span>
                    </span>
                    <span className="mt-3 block">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-slate-400">
                        Assign to
                      </span>
                      <span className="flex flex-wrap gap-1.5">
                        {roomMembers.map((member) => {
                          const assigned = proposal.assigneeIds.includes(member.id)
                          return (
                            <button
                              key={member.id}
                              type="button"
                              aria-label={`Assign ${member.name} to ${proposal.title}`}
                              aria-pressed={assigned}
                              onClick={() => toggleProposalAssignee(index, member.id)}
                              className={`flex items-center gap-1.5 border px-2 py-1 text-[10px] font-semibold transition ${
                                assigned
                                  ? 'border-teal-300 bg-teal-50 text-teal-700'
                                  : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                              }`}
                            >
                              <Avatar member={member} size="xs" />
                              {member.name}
                            </button>
                          )
                        })}
                      </span>
                    </span>
                  </span>
                </div>
              )
            })}
          </div>

          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
          <p className="border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
            New tasks start in <strong>To-do</strong>. AI output is a suggestion: review it before
            adding. Selected tasks are created on the project server.
          </p>
        </div>
      ) : (
        <form id="ai-split-form" className="space-y-4 px-5 py-4" onSubmit={generate}>
          <div className="flex items-start gap-2.5 border border-teal-100 bg-teal-50/60 px-3 py-2.5">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-teal-600" />
            <p className="text-[11px] leading-relaxed text-teal-800">
              Gemini reads this room’s title, description, deadline, members and existing task
              titles. Files and attachments are never sent.
            </p>
          </div>

          <label className="field-label">
            Project brief or meeting notes <span className="font-normal text-slate-400">(optional)</span>
            <textarea
              className="field min-h-[110px] resize-y"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="e.g. We need a registration flow, an event detail page, and a demo checklist before Dec 12. Rafael handles frontend, Yosua owns design, Ihsan writes the API."
              maxLength={1200}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <label className="field-label">
              Number of tasks
              <select
                className="field"
                value={count}
                onChange={(event) => setCount(Number(event.target.value))}
              >
                {[3, 4, 5, 6, 7, 8].map((value) => (
                  <option key={value} value={value}>
                    {value} tasks
                  </option>
                ))}
              </select>
            </label>
            <div className="border border-slate-200 bg-slate-50 px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">
                Room context
              </p>
              <p className="mt-1 truncate text-[11px] font-bold text-slate-700">{room.title}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {room.tasks.length} existing task{room.tasks.length === 1 ? '' : 's'} · Deadline{' '}
                {formatShort(room.deadline)}
              </p>
            </div>
          </div>

          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
          <p className="text-[11px] leading-relaxed text-slate-400">
            Gemini returns proposals only. Nothing is added until you review and select the tasks.
          </p>
        </form>
      )}
    </Modal>
    {confirmExistingBalance && (
      <ConfirmDialog
        title="Balance existing workload?"
        subtitle={`${eligibleExistingTasks.length} To-do task${eligibleExistingTasks.length === 1 ? '' : 's'} will be considered.`}
        confirmLabel="Balance tasks"
        onConfirm={() => void balanceExistingAssignments()}
        onClose={() => setConfirmExistingBalance(false)}
      >
        Only unstarted To-do tasks without submissions will be reassigned. Tasks already in progress,
        awaiting approval, or completed will stay unchanged.
      </ConfirmDialog>
    )}
    </>
  )
}
