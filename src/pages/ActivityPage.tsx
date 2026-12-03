import { useState } from 'react'
import { Check, Clock, Inbox, RotateCcw, Send } from 'lucide-react'
import type { AppState, Member, Room, Task } from '../types'
import { logTimeLabel } from '../lib/date'
import { memberById } from '../lib/selectors'
import { useStore } from '../lib/store'
import { EmptyState } from '../components/ui'

const LOG_DOT: Record<string, string> = {
  done: 'bg-emerald-500',
  progress: 'bg-sky-500',
  comment: 'bg-teal-500',
}

export function ActivityPage({
  state,
  currentUser,
  onOpenRoom,
}: {
  state: AppState
  currentUser: Member
  onOpenRoom: (room: Room) => void
}) {
  const myRooms = state.rooms.filter((room) => room.memberIds.includes(currentUser.id))

  const ledRooms = myRooms.filter((room) => room.ownerId === currentUser.id)
  const approvals = ledRooms.flatMap((room) =>
    room.tasks
      .filter((task) => task.status === 'approval')
      .map((task) => ({ room, task })),
  )

  const logs = state.logs.filter((log) => log.userId === currentUser.id).slice(0, 12)

  return (
    <div className="mx-auto max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
      <div>
        <p className="eyebrow">Personal workspace</p>
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
          {currentUser.name}&apos;s work queue
        </h2>
      </div>

      {ledRooms.length > 0 && (
        <section className="mt-5">
          <div className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Approval inbox</h3>
              <span className="flex items-center gap-1 text-xs font-semibold text-sky-700">
                <Clock size={11} />
                {approvals.length} waiting for review
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {approvals.map(({ room, task }) => (
                <ApprovalRow
                  key={`${room.id}-${task.id}`}
                  room={room}
                  task={task}
                  members={state.members}
                  onOpen={() => onOpenRoom(room)}
                />
              ))}
              {approvals.length === 0 && (
                <div className="p-5">
                  <EmptyState
                    icon={<Check size={18} />}
                    title="Nothing waiting for review"
                    description="Submitted work from your rooms lands here, so you can approve it or send it back with a note."
                  />
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="mt-5">
        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">Work log</h3>
            <span className="text-xs text-slate-400">{logs.length} recent events</span>
          </div>
          <div className="divide-y divide-slate-100">
            {logs.map((log) => (
              <div key={log.id} className="px-5 py-4">
                <div className="flex items-start gap-2.5">
                  <span
                    className={`mt-1.5 size-1.5 shrink-0 ${LOG_DOT[log.tone] ?? 'bg-slate-300'}`}
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-slate-800">{log.action}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      {log.detail}
                    </p>
                    <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-[.1em] text-slate-400">
                      {logTimeLabel(log.at)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
            {logs.length === 0 && (
              <div className="p-5">
                <EmptyState
                  icon={<Inbox size={18} />}
                  title="Nothing logged yet"
                  description="Task updates from your rooms will appear here."
                />
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

function ApprovalRow({
  room,
  task,
  members,
  onOpen,
}: {
  room: Room
  task: Task
  members: Member[]
  onOpen: () => void
}) {
  const { moveTask, requestRevision } = useStore()
  const [revisionOpen, setRevisionOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const assignees = task.assignees
    .map((id) => memberById(members, id))
    .filter((member): member is Member => Boolean(member))

  async function approve() {
    setBusy(true)
    await moveTask(room.id, task.id, 1)
    setBusy(false)
  }

  async function sendRevision() {
    if (!note.trim() || busy) return
    setBusy(true)
    const result = await requestRevision(room.id, task.id, note.trim())
    setBusy(false)
    if (result.ok) {
      setNote('')
      setRevisionOpen(false)
    }
  }

  return (
    <div className="px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onOpen}
            className="truncate text-left text-[11px] font-bold text-slate-800 transition hover:text-teal-700"
            title={`Open ${room.title}`}
          >
            {task.title}
          </button>
          <p className="mt-1 text-[11px] text-slate-400">
            {room.title} · {assignees.map((member) => member.name).join(', ') || 'Unassigned'} ·{' '}
            {task.submissions?.length ?? 0} file{(task.submissions?.length ?? 0) === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRevisionOpen((value) => !value)}
            className="secondary-btn"
          >
            <RotateCcw size={12} />
            Request changes
          </button>
          <button type="button" onClick={() => void approve()} disabled={busy} className="primary-btn">
            <Check size={13} />
            Approve
          </button>
        </div>
      </div>

      {revisionOpen && (
        <div className="mt-2 flex items-start gap-2">
          <textarea
            className="field min-h-[54px] flex-1 resize-y"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="What needs to change before this can be approved?"
            maxLength={400}
            autoFocus
          />
          <button
            type="button"
            onClick={() => void sendRevision()}
            disabled={!note.trim() || busy}
            className="primary-btn shrink-0"
          >
            <Send size={12} />
            Send back
          </button>
        </div>
      )}
    </div>
  )
}
