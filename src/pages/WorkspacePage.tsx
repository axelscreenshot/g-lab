import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gauge,
  Paperclip,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react'
import type { Member, Room, Task } from '../types'
import {
  countdownTo,
  deadlineMoment,
  dueTone,
  formatLong,
  formatShort,
} from '../lib/date'
import {
  COLOR_HEX,
  PRIORITY_META,
  STATUS_META,
  balanceScore,
  completedToday,
  contribution,
  memberById,
  progressTone,
  roomProgress,
  upcomingDeadlines,
  workload,
} from '../lib/selectors'
import { useStore } from '../lib/store'
import { Avatar, AvatarStack, ProgressBar } from '../components/ui'
import { TaskDetailModal } from '../modals'

// Contribution ring geometry in viewBox units. Dashes use real path units so the
// round caps and the gap between slices stay consistent around the whole ring.
const RING_SIDE = 90
const RING_RADIUS = 28
const RING_STROKE = 8
const RING_GAP = 9
const RING_LENGTH = (RING_SIDE - RING_RADIUS * 2) * 4 + 2 * Math.PI * RING_RADIUS

export function WorkspacePage({
  room,
  focusTaskId,
  onAddTask,
  onAiSplit,
  onRecap,
  onMembers,
  onTasks,
}: {
  room: Room
  focusTaskId?: string | null
  onAddTask: () => void
  onAiSplit: () => void
  onRecap: () => void
  onMembers: () => void
  onTasks: () => void
}) {
  const { state, moveTask, onlineIds } = useStore()
  const [countdown, setCountdown] = useState(() => countdownTo(deadlineMoment(room.deadline)))
  const [detailId, setDetailId] = useState<string | null>(null)
  const [boardTab, setBoardTab] = useState<Task['status']>('todo')
  const appliedFocus = useRef<string | null>(null)

  // A notification can deep-link to one task without reopening it after a poll.
  useEffect(() => {
    if (!focusTaskId || appliedFocus.current === focusTaskId) return
    if (!room.tasks.some((task) => task.id === focusTaskId)) return
    appliedFocus.current = focusTaskId
    setDetailId(focusTaskId)
  }, [focusTaskId, room.tasks])

  useEffect(() => {
    const update = () => setCountdown(countdownTo(deadlineMoment(room.deadline)))
    update()
    const id = window.setInterval(update, 1000)
    return () => window.clearInterval(id)
  }, [room.deadline])

  const progress = roomProgress(room)
  const tone = progressTone(progress.pct)
  const work = workload(room, state.members)
  const score = balanceScore(room, state.members)
  const contrib = contribution(room, state.members)
  const isLeader = room.ownerId === state.sessionUserId
  const deadlines = upcomingDeadlines(room)
  const todayDone = completedToday(room)

  const roomMembers = room.memberIds
    .map((id) => memberById(state.members, id))
    .filter((m): m is Member => Boolean(m))
  const onlineSet = new Set(onlineIds)
  const onlineRoomMembers = roomMembers.filter((member) => onlineSet.has(member.id))

  const balanceLabel =
    score >= 85 ? 'Balanced' : score >= 70 ? 'Watch the load' : 'Needs attention'
  const balanceColor =
    score >= 85 ? 'text-emerald-600' : score >= 70 ? 'text-amber-600' : 'text-rose-600'

  const maxPoints = Math.max(1, ...work.rows.map((row) => row.points))
  const scale = Math.max(maxPoints, work.ideal * 2, 1)

  const detailTask = detailId ? (room.tasks.find((task) => task.id === detailId) ?? null) : null
  const boardTabIndex = Math.max(
    0,
    STATUS_META.findIndex((column) => column.id === boardTab),
  )

  const segments = (() => {
    const rows = contrib.rows.filter((row) => row.count > 0)
    const credited = rows.reduce((sum, row) => sum + row.count, 0) || 1
    let cursor = 0
    return rows.map((row) => {
      const start = cursor
      const length = (row.count / credited) * 100
      cursor += length
      return { row, start, length }
    })
  })()

  return (
    <div className="mx-auto max-w-7xl px-5 py-7 sm:px-8 sm:py-9">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Project workspace</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
            Dashboard
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isLeader && (
            <button type="button" onClick={onAiSplit} className="primary-btn">
              <Sparkles size={14} />
              AI Split Tasks
              <span className="bg-teal-500/40 px-1.5 py-0.5 text-[8px] font-bold tracking-[.1em]">
                BETA
              </span>
            </button>
          )}
          <button type="button" onClick={onRecap} className="primary-btn">
            <Wand2 size={14} />
            One-Click Recap
          </button>
        </div>
      </div>

      {/* Countdown ------------------------------------------------------- */}
      <section className="panel mt-5 px-5 py-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
          <div className="grid w-full grid-cols-4 gap-2 sm:flex-1 sm:gap-3">
            {[
              { label: 'Days', value: countdown.days },
              { label: 'Hours', value: countdown.hours },
              { label: 'Minutes', value: countdown.minutes },
              { label: 'Seconds', value: countdown.seconds },
            ].map((tile) => (
              <div
                key={tile.label}
                className="border border-teal-100 bg-teal-50/50 px-1 py-3 text-center sm:px-2 sm:py-4"
              >
                <p className="text-xl font-extrabold tabular-nums tracking-tight text-teal-700 sm:text-2xl">
                  {String(tile.value).padStart(2, '0')}
                </p>
                <p className="mt-1 text-[9px] font-semibold text-slate-400">{tile.label}</p>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-4 sm:min-w-[190px] sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
            <p
              className={`text-[10px] font-bold uppercase tracking-[.14em] ${
                countdown.expired ? 'text-rose-500' : 'text-teal-600'
              }`}
            >
              {countdown.expired ? 'Deadline passed' : 'Time remaining'}
            </p>
            <p className="mt-2 text-sm font-bold text-slate-800">{formatLong(room.deadline)}</p>
            <p className="mt-0.5 text-xs text-slate-400">23:59 WIB</p>
          </div>
        </div>
      </section>

      {/* Stat cards ------------------------------------------------------ */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-[10px] font-semibold text-slate-400">Overall completion</p>
            <span className={`grid size-7 place-items-center ${tone.icon}`}>
              <Check size={13} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-extrabold tracking-tight text-slate-950">
            {progress.pct}%
          </p>
          <ProgressBar value={progress.pct} className="mt-3" barClassName="bg-teal-600" />
          <button
            type="button"
            onClick={onTasks}
            className="mt-2 text-left text-[10px] text-slate-400 transition hover:text-teal-700"
          >
            +{todayDone} completed today · {progress.done}/{progress.total} total
          </button>
        </div>

        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-[10px] font-semibold text-slate-400">Workload balance</p>
            <span className="grid size-7 place-items-center bg-teal-50 text-teal-600">
              <Gauge size={13} />
            </span>
          </div>
          <p className={`mt-3 text-[22px] font-extrabold leading-tight ${balanceColor}`}>
            {balanceLabel}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-400">
            <span className="size-1.5 bg-emerald-500" />
            Ideal range
            <span className="text-slate-300">·</span>
            {score} score
          </p>
        </div>

        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-[10px] font-semibold text-slate-400">Upcoming deadlines</p>
            <span className="grid size-7 place-items-center bg-amber-50 text-amber-600">
              <Clock size={13} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-extrabold tabular-nums tracking-tight text-slate-950">
            {deadlines.count}
          </p>
          <p className="mt-2 text-[10px] text-slate-400">
            <span className={deadlines.within24 > 0 ? 'font-semibold text-amber-600' : ''}>
              {deadlines.within24} due within 24h
            </span>
            <span className="mx-1 text-slate-300">·</span>
            <span className={deadlines.overdue > 0 ? 'font-semibold text-rose-600' : ''}>
              {deadlines.overdue} overdue
            </span>
          </p>
        </div>

        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-[10px] font-semibold text-slate-400">Active members</p>
            <span className="grid size-7 place-items-center bg-sky-50 text-sky-600">
              <Users size={13} />
            </span>
          </div>
          <button
            type="button"
            onClick={onMembers}
            className="mt-3 flex w-full items-center gap-2 text-left"
          >
            <span className="text-3xl font-extrabold tabular-nums tracking-tight text-slate-950">
              {roomMembers.length}
            </span>
            <AvatarStack members={roomMembers} max={4} size="md" />
            <span
              className={`ml-auto flex items-center gap-1.5 text-[9px] font-semibold ${
                onlineRoomMembers.length ? 'text-emerald-600' : 'text-slate-400'
              }`}
              title={onlineRoomMembers.map((member) => member.name).join(', ') || 'Nobody online'}
            >
              <span
                className={`size-1.5 rounded-full ${
                  onlineRoomMembers.length ? 'bg-emerald-500' : 'bg-slate-300'
                }`}
              />
              {onlineRoomMembers.length} of {roomMembers.length} online
            </span>
          </button>
        </div>
      </section>

      {/* Workload + contribution ----------------------------------------- */}
      <section className="mt-4 grid gap-3 lg:grid-cols-12">
        <div className="panel lg:col-span-7">
          <div className="panel-head">
            <h3 className="panel-title">Workload distribution</h3>
            <span className="legend">
              Ideal Avg: <strong className="font-bold text-slate-500">{work.ideal.toFixed(1)}</strong>
            </span>
          </div>
          <div className="space-y-4 px-5 py-5">
            {work.rows.map((row) => {
              const barColor =
                row.points === 0
                  ? 'bg-slate-200'
                  : row.points <= work.ideal
                    ? 'bg-slate-300'
                    : 'bg-amber-500'
              return (
                <div key={row.member.id} className="flex items-center gap-3">
                  <Avatar member={row.member} size="md" />
                  <span className="w-14 shrink-0 truncate text-[11px] font-semibold text-slate-600">
                    {row.member.name}
                  </span>
                  <div className="relative h-2 flex-1 bg-slate-100">
                    <div
                      className={`h-2 transition-all duration-500 ${barColor}`}
                      style={{ width: `${Math.min(100, (row.points / scale) * 100)}%` }}
                    />
                    <div
                      className="absolute -top-1 h-4 w-px bg-slate-300"
                      style={{ left: `${Math.min(100, (work.ideal / scale) * 100)}%` }}
                      title="Ideal average"
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right text-[11px] font-bold tabular-nums text-slate-500">
                    {row.points}pt
                  </span>
                </div>
              )
            })}
            {work.rows.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">No members yet.</p>
            )}
          </div>
        </div>

        <div className="panel lg:col-span-5">
          <div className="panel-head">
            <h3 className="panel-title">Contribution analytics</h3>
            <span className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
              Live share
            </span>
          </div>
          {contrib.done === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-10">
              <div className="grid size-24 place-items-center border border-dashed border-slate-200 text-center">
                <span className="text-[9px] font-semibold text-slate-400">
                  No completed
                  <br />
                  tasks yet
                </span>
              </div>
              <p className="mt-4 text-[10px] text-slate-400">
                Contribution appears once work is done.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-5 px-5 py-5">
              <div className="relative size-24 shrink-0">
                <svg viewBox="0 0 100 100" className="size-24" aria-hidden="true">
                  <rect
                    x="5"
                    y="5"
                    width="90"
                    height="90"
                    rx="28"
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth="8"
                  />
                  {segments.map(({ row, start, length }) => {
                    const from = (start / 100) * RING_LENGTH
                    const span = (length / 100) * RING_LENGTH
                    const capsule = span - RING_GAP - RING_STROKE
                    const rounded = capsule > 0.5
                    const drawn = rounded ? capsule : Math.max(span - RING_GAP, 0.5)
                    const inset = rounded ? RING_GAP / 2 + RING_STROKE / 2 : RING_GAP / 2
                    return (
                      <rect
                        key={row.member.id}
                        x="5"
                        y="5"
                        width={RING_SIDE}
                        height={RING_SIDE}
                        rx={RING_RADIUS}
                        fill="none"
                        stroke={COLOR_HEX[row.member.color] ?? '#94a3b8'}
                        strokeWidth={RING_STROKE}
                        strokeLinecap={rounded ? 'round' : 'butt'}
                        strokeDasharray={`${drawn} ${RING_LENGTH}`}
                        strokeDashoffset={-(from + inset)}
                      />
                    )
                  })}
                </svg>
                <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                  <div>
                    <p className="text-base font-extrabold tabular-nums leading-none text-slate-900">
                      {progress.pct}%
                    </p>
                    <p className="mt-1 text-[7px] font-bold uppercase tracking-[.1em] text-slate-400">
                      Complete
                    </p>
                  </div>
                </div>
              </div>

              <div className="min-w-[150px] flex-1 space-y-2.5">
                {contrib.rows.map((row, index) => (
                  <div key={row.member.id} className="flex items-center gap-2">
                    <span className="w-3 text-[9px] tabular-nums text-slate-400">{index + 1}</span>
                    <Avatar member={row.member} size="sm" />
                    <span className="flex-1 truncate text-[10px] font-semibold text-slate-600">
                      {row.member.name}
                    </span>
                    <span
                      className="size-1.5 shrink-0"
                      style={{ background: COLOR_HEX[row.member.color] }}
                    />
                    <span className="w-8 text-right text-[10px] font-bold tabular-nums text-slate-500">
                      {row.pct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Task board ------------------------------------------------------ */}
      <section className="mt-6">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold tracking-tight text-slate-900">Task Board</h3>
          {isLeader && (
            <button
              type="button"
              onClick={onAddTask}
              className="flex items-center gap-1 text-[11px] font-bold text-teal-600 transition hover:text-teal-800"
            >
              <Plus size={13} />
              Add task
            </button>
          )}
        </div>

        <div className="mt-3 border border-slate-200 bg-white">
          <div
            className="relative grid grid-cols-2 sm:grid-cols-4"
            style={
              {
                '--tab-index': boardTabIndex,
                '--tab-col': boardTabIndex % 2,
                '--tab-row': Math.floor(boardTabIndex / 2),
              } as CSSProperties
            }
          >
            {STATUS_META.map((column) => {
              const count = room.tasks.filter((task) => task.status === column.id).length
              const active = boardTab === column.id
              return (
                <button
                  key={column.id}
                  type="button"
                  onClick={() => setBoardTab(column.id)}
                  aria-pressed={active}
                  className={`flex items-center justify-center gap-2 border-b-[3px] border-b-transparent px-3 py-3 text-[10px] font-bold transition sm:px-4 ${
                    active
                      ? 'bg-white text-teal-700'
                      : 'bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={`size-1.5 shrink-0 ${column.dot}`} />
                    <span className="truncate">{column.label}</span>
                  </span>
                  <span
                    className={`shrink-0 border px-1.5 py-0.5 text-[9px] tabular-nums ${
                      active
                        ? 'border-teal-200 bg-teal-50 text-teal-700'
                        : 'border-slate-200 bg-white text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
            <span aria-hidden="true" className="board-tab-indicator" />
          </div>

          <div className="bg-slate-50/70 p-3">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {room.tasks
                .filter((task) => task.status === boardTab)
                .map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    members={state.members}
                    isLeader={isLeader}
                    viewerId={state.sessionUserId}
                    onMove={(direction) => moveTask(room.id, task.id, direction)}
                    onOpen={() => setDetailId(task.id)}
                  />
                ))}
            </div>
            {room.tasks.filter((task) => task.status === boardTab).length === 0 && (
              <p className="border border-dashed border-slate-300 bg-white/60 px-4 py-10 text-center text-[11px] font-semibold text-slate-400">
                No tasks in this tab
              </p>
            )}
          </div>
        </div>
      </section>

      {detailTask && (
        <TaskDetailModal
          roomId={room.id}
          task={detailTask}
          members={state.members}
          isLeader={isLeader}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  )
}

function TaskCard({
  task,
  members,
  isLeader,
  viewerId,
  onMove,
  onOpen,
}: {
  task: Task
  members: Member[]
  isLeader: boolean
  viewerId: string | null
  onMove: (direction: -1 | 1) => void
  onOpen: () => void
}) {
  const done = task.status === 'done'
  const inProgress = task.status === 'progress'
  const approval = task.status === 'approval'
  // The permission matrix only lets the leader or an assignee change the status.
  const canWorkOn = isLeader || Boolean(viewerId && task.assignees.includes(viewerId))
  const priority = PRIORITY_META[task.priority]
  const assignees = task.assignees
    .map((id) => memberById(members, id))
    .filter((m): m is Member => Boolean(m))
  const first = assignees[0]
  const tone = dueTone(task.due, done)

  return (
    <article
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      tabIndex={0}
      aria-label={`Open details for ${task.title}`}
      className="group flex h-full min-h-[176px] cursor-pointer flex-col border border-slate-200 bg-white p-4 shadow-sm transition hover:border-teal-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
    >
      <div className="flex items-center justify-between">
        <span className="bg-slate-100 px-1.5 py-0.5 text-[8px] font-bold tracking-[.08em] text-slate-500">
          {task.category}
        </span>
        <span className={`flex items-center gap-1 text-[9px] font-bold ${priority.text}`}>
          <span className={`size-1.5 ${priority.dot}`} />
          {priority.label}
        </span>
      </div>

      <div className="mt-2 flex items-start gap-2">
        <span
          role="img"
          aria-label={
            done ? 'Done' : approval ? 'Waiting for approval' : inProgress ? 'Work in progress' : 'To-do'
          }
          title={
            done ? 'Done' : approval ? 'Waiting for approval' : inProgress ? 'Work in progress' : 'To-do'
          }
          className={`mt-0.5 grid size-4 shrink-0 place-items-center border ${
            done
              ? 'border-emerald-500 bg-emerald-500 text-white'
              : approval
                ? 'border-sky-400 bg-sky-50 text-sky-600'
                : inProgress
                  ? 'border-amber-400 bg-amber-50 text-amber-500'
                  : 'border-slate-300 text-transparent'
          }`}
        >
          {done ? (
            <Check size={10} />
          ) : approval ? (
            <Clock size={10} />
          ) : inProgress ? (
            <RefreshCw size={10} className="animate-spin [animation-duration:3s]" />
          ) : (
            <Check size={10} />
          )}
        </span>
        <h4
          className={`text-[13px] font-semibold leading-snug ${
            done ? 'text-slate-400 line-through' : 'text-slate-800'
          }`}
        >
          {task.title}
        </h4>
      </div>

      {task.description && !done && (
        <p className="mt-1.5 line-clamp-2 text-[10px] leading-relaxed text-slate-400">
          {task.description}
        </p>
      )}

      {approval && !isLeader && (
        <p className="mt-2 border border-sky-100 bg-sky-50 px-2 py-1.5 text-[9px] font-semibold text-sky-700">
          Awaiting Leader approval
        </p>
      )}

      {task.status === 'progress' && task.revision && (
        <p className="mt-2 line-clamp-2 border border-amber-100 bg-amber-50 px-2 py-1.5 text-[9px] font-semibold text-amber-700">
          Revision: {task.revision.note}
        </p>
      )}

      {task.attachment && (
        <div className="mt-2 w-full overflow-hidden border border-slate-200 bg-slate-50">
          {task.attachment.type.startsWith('image/') ? (
            <img
              src={task.attachment.url}
              alt={task.attachment.name}
              className="max-h-28 w-full object-cover"
            />
          ) : (
            <a
              href={task.attachment.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-2 py-2 text-[10px] text-slate-500 hover:text-teal-700"
            >
              <Paperclip size={11} />
              {task.attachment.name}
            </a>
          )}
        </div>
      )}

      {approval && (task.submissions?.length ?? 0) > 0 && (
        <div className="mt-2 flex items-center gap-1.5 border border-sky-100 bg-sky-50 px-2 py-1.5 text-[9px] font-semibold text-sky-700">
          <Paperclip size={11} />
          Attached file
          <span className="ml-auto tabular-nums">{task.submissions?.length}</span>
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <div className="flex min-w-0 items-center gap-1.5">
          {first && (
            <>
              <Avatar member={first} size="sm" />
              <span className="truncate text-[10px] text-slate-500">{first.name}</span>
              {assignees.length > 1 && (
                <span className="text-[9px] font-semibold text-slate-400">
                  +{assignees.length - 1}
                </span>
              )}
            </>
          )}
          {!first && <span className="text-[10px] text-slate-400">Unassigned</span>}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className={`deadline ${tone}`}>
            <Calendar size={9} />
            {formatShort(task.due)}
          </span>
          <div className="flex items-center">
            {!approval && task.status !== 'todo' && canWorkOn && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onMove(-1)
                }}
                aria-label={`Move ${task.title} back`}
                title={approval ? 'Send back for changes' : 'Move back'}
                className="grid size-6 place-items-center border border-slate-300 bg-white text-slate-500 shadow-sm transition hover:border-slate-400 hover:bg-slate-100 hover:text-slate-800"
              >
                <ChevronLeft size={14} />
              </button>
            )}
            {task.status === 'todo' && canWorkOn && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onMove(1)
                }}
                aria-label={`Move ${task.title} forward`}
                title="Move forward"
                className="grid size-6 place-items-center border border-slate-300 bg-white text-slate-500 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
              >
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}
