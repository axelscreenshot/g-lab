import { useState, type FormEvent } from 'react'
import { ArrowLeft, Check, Loader2, Sparkles } from 'lucide-react'
import type { AiTaskProposal, Room } from '../types'
import { useStore } from '../lib/store'
import { api } from '../lib/api'
import { formatShort } from '../lib/date'
import {
  balanceProposals,
  normalizeProposals,
  toTaskDrafts,
  toggleProposalAssignee,
} from '../lib/aiPlan'
import { AiPlanBanner, AiPlanReview, AiPlanSteps } from './AiPlanReview'
import { Modal } from './ui'

/**
 * Splits one task that is already on the board into smaller steps. Generating
 * brand-new tasks from the project brief lives in the Add a new to-do modal.
 */
export function AiSplitModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state, addTasks, notify } = useStore()
  const splittable = room.tasks.filter((task) => task.status !== 'done')
  const [taskId, setTaskId] = useState(splittable[0]?.id ?? '')
  const [count, setCount] = useState(3)
  const [proposals, setProposals] = useState<AiTaskProposal[] | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [model, setModel] = useState('')

  const roomMembers = room.memberIds
    .map((id) => state.members.find((member) => member.id === id))
    .filter((member): member is (typeof state.members)[number] => Boolean(member))
  const sourceTask = splittable.find((task) => task.id === taskId)

  async function generate(event?: FormEvent) {
    event?.preventDefault()
    if (busy) return
    if (!taskId) {
      setError('Pick a task from this board to split.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const result = await api.splitTask(taskId, { count })
      if (!result.ok || !Array.isArray(result.tasks) || result.tasks.length === 0) {
        setError(result.error ?? 'Gemini did not return any steps. Try again.')
        return
      }
      const nextProposals = normalizeProposals(result.tasks, room.memberIds, room.ownerId)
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

  function handleToggleAssignee(index: number, memberId: string) {
    const current = proposals?.[index]
    if (!current) return
    if (current.assigneeIds.length === 1 && current.assigneeIds[0] === memberId) {
      setError('Each task needs at least one assignee.')
      return
    }
    setError('')
    setProposals((items) => (items ? toggleProposalAssignee(items, index, memberId) : items))
  }

  function balanceAssignments() {
    if (!proposals) return
    setProposals(
      balanceProposals(
        proposals,
        roomMembers,
        room.tasks.map((task) => ({ assignees: task.assignees, points: task.points })),
      ),
    )
    setError('')
    notify('Balanced the AI task assignments against the current room workload.')
  }

  async function addSelected() {
    if (!proposals || adding) return
    const chosen = proposals.filter((_, index) => selected.has(index))
    if (!chosen.length) {
      setError('Select at least one step to add.')
      return
    }

    setError('')
    setAdding(true)
    const result = await addTasks(room.id, toTaskDrafts(chosen))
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

  return (
    <Modal
      title="AI-Assisted Task Split"
      subtitle="Break one task that is already on this board into smaller steps."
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
              {adding ? 'Adding…' : `Add ${selected.size} task${selected.size === 1 ? '' : 's'}`}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className="secondary-btn mr-auto">
              Cancel
            </button>
            <button
              type="submit"
              form="ai-split-form"
              disabled={busy || !taskId}
              className="primary-btn"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {busy ? 'Splitting…' : 'Split with Gemini'}
            </button>
          </>
        )
      }
    >
      <AiPlanBanner model={model} ready={Boolean(proposals)} />
      <AiPlanSteps step={proposals ? 1 : 0} />

      {proposals ? (
        <AiPlanReview
          proposals={proposals}
          members={roomMembers}
          selected={selected}
          onToggle={toggle}
          onToggleAssignee={handleToggleAssignee}
          onBalance={balanceAssignments}
          onRegenerate={() => void generate()}
          busy={busy}
          error={error}
        />
      ) : (
        <form id="ai-split-form" className="space-y-4 px-5 py-4" onSubmit={generate}>
          <div className="flex items-start gap-2.5 border border-teal-100 bg-teal-50/60 px-3 py-2.5">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-teal-600" />
            <p className="text-[11px] leading-relaxed text-teal-800">
              Gemini only breaks the task you pick into smaller steps. It does not invent new work;
              add new tasks from <strong>Add a new to-do</strong>.
            </p>
          </div>

          <label className="field-label">
            Task to split
            <select
              className="field"
              value={taskId}
              onChange={(event) => setTaskId(event.target.value)}
            >
              {splittable.length === 0 && <option value="">No open tasks on this board</option>}
              {splittable.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <label className="field-label">
              Number of steps
              <select
                className="field"
                value={count}
                onChange={(event) => setCount(Number(event.target.value))}
              >
                {[2, 3, 4, 5, 6].map((value) => (
                  <option key={value} value={value}>
                    {value} steps
                  </option>
                ))}
              </select>
            </label>
            <div className="border border-slate-200 bg-slate-50 px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">
                Task context
              </p>
              <p className="mt-1 truncate text-[11px] font-bold text-slate-700">
                {sourceTask?.title ?? 'Nothing selected'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {sourceTask
                  ? `${sourceTask.category} · ${sourceTask.points} pts · Due ${formatShort(sourceTask.due)}`
                  : 'Pick an open task to continue.'}
              </p>
            </div>
          </div>

          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
          <p className="text-[11px] leading-relaxed text-slate-400">
            Gemini returns proposals only. The original task stays untouched until you add the
            steps you select.
          </p>
        </form>
      )}
    </Modal>
  )
}
