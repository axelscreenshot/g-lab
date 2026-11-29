import { Check, Inbox } from 'lucide-react'
import type { AppState, Member, Room, Task } from '../types'
import { formatShort, logTimeLabel } from '../lib/date'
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
  const { toggleTask } = useStore()

  const myRooms = state.rooms.filter((room) => room.memberIds.includes(currentUser.id))

  const myTasks = myRooms.flatMap((room) =>
    room.tasks
      .filter((task) => task.assignees.includes(currentUser.id))
      .map((task) => ({ room, task })),
  )

  const openCount = myTasks.filter((entry) => entry.task.status === 'todo').length
  const progressCount = myTasks.filter((entry) => entry.task.status === 'progress').length
  const doneCount = myTasks.filter((entry) => entry.task.status === 'done').length
  const queue = myTasks.filter((entry) => entry.task.status !== 'done')

  const logs = state.logs.filter((log) => log.userId === currentUser.id).slice(0, 12)

  return (
    <div className="mx-auto max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
      <div className="flex items-end justify-between">
        <div>
          <p className="eyebrow">Personal workspace</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
            {currentUser.name}&apos;s work queue
          </h2>
        </div>
        <div
          title={currentUser.name}
          className={`profile-avatar grid size-11 shrink-0 place-items-center overflow-hidden text-xs font-bold text-white ring-2 ring-white ${currentUser.color}`}
        >
          {currentUser.initials}
        </div>
      </div>

      <section className="mt-7 grid grid-cols-3 gap-3">
        {[
          { label: 'Open tasks', value: openCount, color: 'text-teal-600' },
          { label: 'In progress', value: progressCount, color: 'text-sky-600' },
          { label: 'Completed', value: doneCount, color: 'text-emerald-600' },
        ].map((stat) => (
          <div key={stat.label} className="border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[9px] font-bold uppercase tracking-[.13em] text-slate-400">
              {stat.label}
            </p>
            <p className={`mt-2 text-2xl font-extrabold tabular-nums ${stat.color}`}>
              {stat.value}
            </p>
          </div>
        ))}
      </section>

      <section className="mt-5 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">To-do list</h3>
            <span className="text-[10px] text-slate-400">
              {queue.length} remaining
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {queue.map(({ room, task }) => (
              <ActivityTaskRow
                key={`${room.id}-${task.id}`}
                room={room}
                task={task}
                members={state.members}
                onOpen={() => onOpenRoom(room)}
                onComplete={() => toggleTask(room.id, task.id)}
              />
            ))}
            {queue.length === 0 && (
              <div className="p-5">
                <EmptyState
                  icon={<Inbox size={18} />}
                  title="Your queue is clear"
                  description="No open tasks assigned to you across your rooms. New assignments show up here."
                />
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3 className="panel-title">Work log</h3>
            <span className="text-[10px] text-slate-400">{logs.length} recent events</span>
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
                    <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                      {log.detail}
                    </p>
                    <p className="mt-1.5 text-[9px] font-semibold uppercase tracking-[.1em] text-slate-400">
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

function ActivityTaskRow({
  room,
  task,
  members,
  onOpen,
  onComplete,
}: {
  room: Room
  task: Task
  members: Member[]
  onOpen: () => void
  onComplete: () => void
}) {
  const assignee = memberById(members, task.assignees[0] ?? '')
  return (
    <div className="flex items-start justify-between gap-3 px-5 py-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`size-1.5 shrink-0 ${
              task.status === 'progress' ? 'bg-emerald-500' : 'bg-slate-300'
            }`}
          />
          <button
            type="button"
            onClick={onOpen}
            className="truncate text-[11px] font-bold text-slate-800 hover:text-teal-700"
            title={`Open ${room.title}`}
          >
            {task.title}
          </button>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-3.5">
          <span className="border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">
            {formatShort(task.due)} · 23:59 WIB
          </span>
          <span className="bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500">
            {task.status === 'progress' ? 'In Progress' : 'To-Do'}
          </span>
          <span className="truncate text-[9px] text-slate-400">{room.title}</span>
        </div>
        {assignee && (
          <p className="mt-1 pl-3.5 text-[9px] text-slate-400">Assigned to {assignee.name}</p>
        )}
      </div>
      <button type="button" onClick={onComplete} className="secondary-btn shrink-0">
        <Check size={13} />
        Complete
      </button>
    </div>
  )
}
