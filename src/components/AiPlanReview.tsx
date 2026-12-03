import { Calendar, RefreshCw, Scale, Sparkles } from 'lucide-react'
import type { AiTaskProposal, Member } from '../types'
import { PRIORITY_META } from '../lib/selectors'
import { formatShort } from '../lib/date'
import { Avatar } from './ui'

/** G-Lab Intelligence strip shared by the AI task planner and the task splitter. */
export function AiPlanBanner({ model, ready }: { model: string; ready: boolean }) {
  return (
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
          ready
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : 'border-slate-300 bg-white text-slate-500'
        }`}
      >
        <span className={`size-1.5 ${ready ? 'bg-emerald-500' : 'bg-slate-400'}`} />
        {ready ? model : 'Gemini ready'}
      </span>
    </div>
  )
}

export function AiPlanSteps({ step }: { step: number }) {
  return (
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
          <span className={`text-xs font-semibold ${index <= step ? 'text-slate-700' : 'text-slate-400'}`}>
            {label}
          </span>
          {index < 1 && <span className="hidden flex-1 border-t border-slate-200 sm:block" />}
        </div>
      ))}
    </div>
  )
}

export function AiPlanReview({
  proposals,
  members,
  selected,
  onToggle,
  onToggleAssignee,
  onBalance,
  onRegenerate,
  busy,
  error,
}: {
  proposals: AiTaskProposal[]
  members: Member[]
  selected: Set<number>
  onToggle: (index: number) => void
  onToggleAssignee: (index: number, memberId: string) => void
  onBalance: () => void
  onRegenerate: () => void
  busy: boolean
  error: string
}) {
  return (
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
          <button type="button" onClick={onBalance} className="secondary-btn">
            <Scale size={12} />
            Balance workload
          </button>
          <button type="button" onClick={onRegenerate} disabled={busy} className="secondary-btn">
            <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
            {busy ? 'Regenerating…' : 'Regenerate'}
          </button>
        </div>
      </div>

      <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
        {proposals.map((proposal, index) => {
          const assignees = members.filter((member) => proposal.assigneeIds.includes(member.id))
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
                onChange={() => onToggle(index)}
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
                    {members.map((member) => {
                      const assigned = proposal.assigneeIds.includes(member.id)
                      return (
                        <button
                          key={member.id}
                          type="button"
                          aria-label={`Assign ${member.name} to ${proposal.title}`}
                          aria-pressed={assigned}
                          onClick={() => onToggleAssignee(index, member.id)}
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
  )
}
