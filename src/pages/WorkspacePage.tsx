import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Gauge,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type { Member, Priority, Room, Status, Task } from '../types'
import {
  DEFAULT_FILTERS,
  filterAndSortTasks,
  filtersActive,
  type BoardFilters,
  type BoardSort,
} from '../lib/board'
import { canSetTaskStatus } from '../lib/permissions'
import { ConfirmDialog } from '../notifications'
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
  STATUS_LABEL,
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
import { Avatar, ProgressBar } from '../components/ui'
import { MemberProfileModal } from '../components/ProfileModal'
import { TaskDetailModal } from '../modals'

// Completion ring geometry in viewBox units. The dash uses real path units so
// the round caps stay proportional around the whole ring.
const RING_SIDE = 90
const RING_RADIUS = 28
const RING_STROKE = 8
const RING_LENGTH = (RING_SIDE - RING_RADIUS * 2) * 4 + 2 * Math.PI * RING_RADIUS

export function WorkspacePage({
  room,
  focusTaskId,
  onAddTask,
  onAiSplit,
  onRecap,
  onTasks,
  onData,
}: {
  room: Room
  focusTaskId?: string | null
  onAddTask: () => void
  onAiSplit: () => void
  onRecap: () => void
  onTasks: () => void
  onData: () => void
}) {
  const { state, moveTask, moveTaskTo, deleteTasks, notify } = useStore()
  const [countdown, setCountdown] = useState(() => countdownTo(deadlineMoment(room.deadline)))
  const [detailId, setDetailId] = useState<string | null>(null)
  const [boardTab, setBoardTab] = useState<Task['status']>('todo')
  const [filters, setFilters] = useState<BoardFilters>(DEFAULT_FILTERS)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<Status | null>(null)
  const [bulkStatus, setBulkStatus] = useState<Status>('progress')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)
  const [profileMember, setProfileMember] = useState<Member | null>(null)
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
  const balanceLabel =
    score >= 85 ? 'Balanced' : score >= 70 ? 'Watch the load' : 'Needs attention'
  const balanceColor =
    score >= 85 ? 'text-emerald-600' : score >= 70 ? 'text-amber-600' : 'text-rose-600'

  const maxPoints = Math.max(1, ...work.rows.map((row) => row.points))
  const scale = Math.max(maxPoints, work.ideal * 2, 1)

  const visibleTasks = useMemo(
    () => filterAndSortTasks(room.tasks, state.members, filters),
    [filters, room.tasks, state.members],
  )
  const visibleIds = useMemo(() => new Set(visibleTasks.map((task) => task.id)), [visibleTasks])
  const selectedTasks = visibleTasks.filter((task) => selected.has(task.id))

  useEffect(() => {
    setSelected((previous) => {
      const next = new Set([...previous].filter((id) => visibleIds.has(id)))
      return next.size === previous.size ? previous : next
    })
  }, [visibleIds])

  const isAssignee = (task: Task) =>
    Boolean(state.sessionUserId && task.assignees.includes(state.sessionUserId))
  const canDrag = (task: Task) => isLeader || isAssignee(task)
  const canDrop = (task: Task, target: Status) =>
    canSetTaskStatus(
      isLeader,
      isAssignee(task),
      task.status,
      target,
      (task.submissions?.length ?? 0) > 0,
    )

  function toggleSelected(taskId: string) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(taskId)) next.delete(taskId)
      else next.add(taskId)
      return next
    })
  }

  function handleDragStart(event: DragEvent<HTMLElement>, task: Task) {
    if (!canDrag(task)) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', task.id)
    setDraggingId(task.id)
  }

  function handleDragOver(event: DragEvent<HTMLElement>, target: Status) {
    const task = draggingId ? room.tasks.find((item) => item.id === draggingId) : null
    if (!task || task.status === target || !canDrop(task, target)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    if (dropTarget !== target) setDropTarget(target)
  }

  function handleDrop(event: DragEvent<HTMLElement>, target: Status) {
    event.preventDefault()
    const taskId = event.dataTransfer.getData('text/plain') || draggingId
    setDraggingId(null)
    setDropTarget(null)
    if (!taskId) return
    const task = room.tasks.find((item) => item.id === taskId)
    if (!task || task.status === target) return
    if (!canDrop(task, target)) {
      notify(
        target === 'approval'
          ? 'Attach your completed work and keep the task In progress before sending it for approval.'
          : 'You do not have permission to move this task there.',
      )
      return
    }
    void moveTaskTo(taskId, target)
  }

  async function applyBulkMove() {
    if (!selectedTasks.length || bulkBusy) return
    setBulkBusy(true)
    let moved = 0
    let failure = ''
    for (const task of selectedTasks) {
      const result = await moveTaskTo(task.id, bulkStatus)
      if (result.ok) moved += 1
      else failure = result.error ?? 'Some tasks could not be moved.'
    }
    setBulkBusy(false)
    setSelected(new Set())
    if (moved) {
      notify(`${moved} task${moved === 1 ? '' : 's'} moved to ${STATUS_LABEL[bulkStatus]}`)
    }
    if (failure) notify(failure)
  }

  async function applyBulkDelete() {
    if (!selectedTasks.length) return
    await deleteTasks(selectedTasks.map((task) => task.id))
    setSelected(new Set())
  }

  const detailTask = detailId ? (room.tasks.find((task) => task.id === detailId) ?? null) : null
  const boardTabIndex = Math.max(
    0,
    STATUS_META.findIndex((column) => column.id === boardTab),
  )

  const contributors = contrib.rows.filter((row) => row.pct > 0)
  const ringPct = progress.pct
  const ringArc =
    ringPct >= 100
      ? RING_LENGTH
      : Math.max((ringPct / 100) * RING_LENGTH - RING_STROKE, 0)
  const ringInset = ringPct >= 100 ? 0 : RING_STROKE / 2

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
              Split a task
              <span className="bg-teal-500/40 px-1.5 py-0.5 text-[10px] font-bold tracking-[.1em]">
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
                <p className="mt-1 text-[11px] font-semibold text-slate-400">{tile.label}</p>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-4 sm:min-w-[190px] sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
            <p
              className={`text-xs font-bold uppercase tracking-[.14em] ${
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
      <section className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-400">Overall completion</p>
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
            className="mt-2 text-left text-xs text-slate-400 transition hover:text-teal-700"
          >
            +{todayDone} completed today · {progress.done}/{progress.total} total
          </button>
        </div>

        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-400">Workload balance</p>
            <span className="grid size-7 place-items-center bg-teal-50 text-teal-600">
              <Gauge size={13} />
            </span>
          </div>
          <p className={`mt-3 text-[22px] font-extrabold leading-tight ${balanceColor}`}>
            {balanceLabel}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-400">
            <span className="size-1.5 bg-emerald-500" />
            Ideal range
            <span className="text-slate-300">·</span>
            {score} score
          </p>
        </div>

        <div className="panel p-5">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-400">Upcoming deadlines</p>
            <span className="grid size-7 place-items-center bg-amber-50 text-amber-600">
              <Clock size={13} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-extrabold tabular-nums tracking-tight text-slate-950">
            {deadlines.count}
          </p>
          <p className="mt-2 text-xs text-slate-400">
            <span className={deadlines.within24 > 0 ? 'font-semibold text-amber-600' : ''}>
              {deadlines.within24} due within 24h
            </span>
            <span className="mx-1 text-slate-300">·</span>
            <span className={deadlines.overdue > 0 ? 'font-semibold text-rose-600' : ''}>
              {deadlines.overdue} overdue
            </span>
          </p>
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
          <p className="px-5 pt-3 text-[11px] text-slate-400">
            Total points assigned to each member, including completed tasks.
          </p>
          <div className="space-y-4 px-5 pb-5 pt-4">
            {work.rows.map((row) => {
              const barColor =
                row.points === 0
                  ? 'bg-slate-200'
                  : row.points <= work.ideal
                    ? 'bg-slate-300'
                    : 'bg-amber-500'
              return (
                <div key={row.member.id} className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setProfileMember(row.member)}
                    aria-label={`View ${row.member.name}'s profile`}
                    className="shrink-0 transition hover:opacity-75"
                  >
                    <Avatar member={row.member} size="md" />
                  </button>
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
            <span className="text-[11px] font-bold uppercase tracking-[.12em] text-slate-400">
              Live share
            </span>
          </div>
          {contrib.done === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-10">
              <div className="grid size-24 place-items-center border border-dashed border-slate-200 text-center">
                <span className="text-[11px] font-semibold text-slate-400">
                  No completed
                  <br />
                  tasks yet
                </span>
              </div>
              <p className="mt-4 text-xs text-slate-400">
                Contribution appears once work is done.
              </p>
            </div>
          ) : (
            <>
              <div className="px-5 pt-5">
                <div
                  className="flex h-2.5 w-full overflow-hidden bg-slate-100"
                  role="img"
                  aria-label={`Contribution share: ${contributors
                    .map((row) => `${row.member.name} ${row.pct}%`)
                    .join(', ')}`}
                >
                  {contributors.map((row) => (
                    <span
                      key={row.member.id}
                      className="h-full transition-all duration-500"
                      style={{
                        width: `${row.pct}%`,
                        background: COLOR_HEX[row.member.color] ?? '#94a3b8',
                      }}
                      title={`${row.member.name}: ${row.pct}%`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 px-5 pb-5 pt-4">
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
                    {ringPct > 0 && (
                      <rect
                        x="5"
                        y="5"
                        width="90"
                        height="90"
                        rx="28"
                        fill="none"
                        stroke="#0d9488"
                        strokeWidth={RING_STROKE}
                        strokeLinecap={ringPct >= 100 ? 'butt' : 'round'}
                        strokeDasharray={`${ringArc} ${RING_LENGTH}`}
                        strokeDashoffset={-ringInset}
                      />
                    )}
                  </svg>
                  <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                    <div>
                      <p className="text-base font-extrabold tabular-nums leading-none text-slate-900">
                        {progress.pct}%
                      </p>
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-[.1em] text-slate-400">
                        Complete
                      </p>
                    </div>
                  </div>
                </div>

                <div className="min-w-[150px] flex-1 space-y-2.5">
                {contrib.rows.map((row, index) => (
                  <div key={row.member.id} className="flex items-center gap-2">
                    <span className="w-3 text-[11px] tabular-nums text-slate-400">{index + 1}</span>
                    <button
                      type="button"
                      onClick={() => setProfileMember(row.member)}
                      aria-label={`View ${row.member.name}'s profile`}
                      className="shrink-0 transition hover:opacity-75"
                    >
                      <Avatar member={row.member} size="sm" />
                    </button>
                    <span className="flex-1 truncate text-xs font-semibold text-slate-600">
                      {row.member.name}
                    </span>
                    <span
                      className="size-1.5 shrink-0"
                      style={{ background: COLOR_HEX[row.member.color] }}
                    />
                    <span className="w-8 text-right text-xs font-bold tabular-nums text-slate-500">
                      {row.pct}%
                    </span>
                  </div>
                ))}
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Task board ------------------------------------------------------ */}
      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold tracking-tight text-slate-900">Task Board</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Drag a card onto a status tab, or use the arrows on the card. Ctrl-click a card
              (Cmd-click on Mac, long-press on a phone) to select several and move them together.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onData} className="secondary-btn">
              <Download size={13} />
              Data
            </button>
            {isLeader && (
              <button type="button" onClick={onAddTask} className="primary-btn">
                <Plus size={14} />
                Add task
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-2 border border-slate-200 bg-white p-3 sm:flex-row sm:flex-wrap sm:items-center">
          <label className="relative min-w-0 flex-1 sm:max-w-xs">
            <span className="sr-only">Search tasks</span>
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={filters.query}
              onChange={(event) => setFilters({ ...filters, query: event.target.value })}
              placeholder="Search tasks or people"
              className="field mt-0 pl-8"
            />
          </label>
          <select
            value={filters.assignee}
            onChange={(event) => setFilters({ ...filters, assignee: event.target.value })}
            aria-label="Filter by assignee"
            className="field mt-0 py-2 sm:w-auto"
          >
            <option value="all">Everyone</option>
            <option value="unassigned">Unassigned</option>
            {roomMembers.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
          <select
            value={filters.priority}
            onChange={(event) =>
              setFilters({ ...filters, priority: event.target.value as Priority | 'all' })
            }
            aria-label="Filter by priority"
            className="field mt-0 py-2 sm:w-auto"
          >
            <option value="all">All priorities</option>
            <option value="high">High</option>
            <option value="med">Med</option>
            <option value="low">Low</option>
          </select>
          <select
            value={filters.sort}
            onChange={(event) => setFilters({ ...filters, sort: event.target.value as BoardSort })}
            aria-label="Sort tasks"
            className="field mt-0 py-2 sm:w-auto"
          >
            <option value="board">Board order</option>
            <option value="due">Due date</option>
            <option value="priority">Priority</option>
            <option value="newest">Newest</option>
          </select>
          {filtersActive(filters) && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="ghost-btn shrink-0"
            >
              <X size={12} />
              Clear
            </button>
          )}
          <span className="text-[11px] font-semibold text-slate-400 sm:ml-auto">
            {visibleTasks.length} of {room.tasks.length} tasks
          </span>
        </div>

        {selected.size > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border border-teal-200 bg-teal-50 px-3 py-2">
            <span className="text-xs font-bold text-teal-800">{selected.size} selected</span>
            <button
              type="button"
              onClick={() => setSelected(new Set(visibleTasks.map((task) => task.id)))}
              className="text-[11px] font-bold text-teal-700 underline-offset-2 hover:underline"
            >
              Select all visible
            </button>
            <select
              value={bulkStatus}
              onChange={(event) => setBulkStatus(event.target.value as Status)}
              aria-label="Move selected tasks to"
              className="field mt-0 w-auto py-1.5 text-xs"
            >
              {STATUS_META.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void applyBulkMove()}
              disabled={bulkBusy}
              className="primary-btn py-1.5"
            >
              {bulkBusy ? 'Moving…' : 'Move selected'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmBulkDelete(true)}
              className="flex items-center gap-1 border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 size={12} /> Delete
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="ghost-btn ml-auto"
            >
              Clear selection
            </button>
          </div>
        )}

        {/* Status tabs: compact like the original board, and drop targets. */}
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
              const count = visibleTasks.filter((task) => task.status === column.id).length
              const active = boardTab === column.id
              const dropping = dropTarget === column.id
              return (
                <button
                  key={column.id}
                  type="button"
                  onClick={() => setBoardTab(column.id)}
                  onDragOver={(event) => handleDragOver(event, column.id)}
                  onDragLeave={(event) => {
                    const next = event.relatedTarget as Node | null
                    if (next && event.currentTarget.contains(next)) return
                    setDropTarget((current) => (current === column.id ? null : current))
                  }}
                  onDrop={(event) => handleDrop(event, column.id)}
                  aria-pressed={active}
                  title={draggingId ? `Drop to move to ${column.label}` : undefined}
                  className={`flex min-h-11 items-center justify-center gap-2 border-b-[3px] border-b-transparent px-3 py-3 text-[11px] font-bold transition sm:px-4 ${
                    dropping
                      ? 'bg-teal-50 text-teal-700 ring-2 ring-inset ring-teal-300'
                      : active
                        ? 'bg-white text-teal-700'
                        : 'bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={`size-1.5 shrink-0 ${column.dot}`} />
                    <span className="truncate">
                      {column.id === 'approval' ? (
                        <>
                          <span className="sm:hidden">Approval</span>
                          <span className="hidden sm:inline">{column.label}</span>
                        </>
                      ) : (
                        column.label
                      )}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 border px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active || dropping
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
              {visibleTasks
                .filter((task) => task.status === boardTab)
                .map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    members={state.members}
                    isLeader={isLeader}
                    viewerId={state.sessionUserId}
                    selected={selected.has(task.id)}
                    dragging={draggingId === task.id}
                    onToggleSelect={() => toggleSelected(task.id)}
                    onDragStart={(event) => handleDragStart(event, task)}
                    onDragEnd={() => {
                      setDraggingId(null)
                      setDropTarget(null)
                    }}
                    onMove={(direction) => moveTask(room.id, task.id, direction)}
                    onOpen={() => setDetailId(task.id)}
                  />
                ))}
            </div>
            {visibleTasks.filter((task) => task.status === boardTab).length === 0 && (
              <p className="border border-dashed border-slate-300 bg-white/60 px-4 py-10 text-center text-[11px] font-semibold text-slate-400">
                No tasks match this view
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
      {profileMember && (
        <MemberProfileModal member={profileMember} onClose={() => setProfileMember(null)} />
      )}

      {confirmBulkDelete && (
        <ConfirmDialog
          title={`Delete ${selectedTasks.length} task${selectedTasks.length === 1 ? '' : 's'}?`}
          subtitle="Bulk delete"
          confirmLabel="Delete tasks"
          onConfirm={() => {
            setConfirmBulkDelete(false)
            void applyBulkDelete()
          }}
          onClose={() => setConfirmBulkDelete(false)}
        >
          <p>
            The selected tasks disappear from this board for everyone. You can undo this from the
            bar that appears at the bottom of the screen.
          </p>
        </ConfirmDialog>
      )}
    </div>
  )
}

function TaskCard({
  task,
  members,
  isLeader,
  viewerId,
  selected = false,
  dragging = false,
  onToggleSelect,
  onDragStart,
  onDragEnd,
  onMove,
  onOpen,
}: {
  task: Task
  members: Member[]
  isLeader: boolean
  viewerId: string | null
  selected?: boolean
  dragging?: boolean
  onToggleSelect?: () => void
  onDragStart?: (event: DragEvent<HTMLElement>) => void
  onDragEnd?: () => void
  onMove: (direction: -1 | 1) => void
  onOpen: () => void
}) {
  const done = task.status === 'done'
  const todo = task.status === 'todo'
  const approval = task.status === 'approval'
  // The permission matrix only lets the leader or an assignee change the status.
  const canWorkOn = isLeader || Boolean(viewerId && task.assignees.includes(viewerId))
  const priority = PRIORITY_META[task.priority]
  const assignees = task.assignees
    .map((id) => memberById(members, id))
    .filter((m): m is Member => Boolean(m))
  const first = assignees[0]
  const tone = dueTone(task.due, done)

  // Selection without a per-card checkbox: ctrl/cmd-click on desktop, long press
  // on touch, so a card stays a single click target for its details.
  const pressTimer = useRef<number | null>(null)
  const pressFired = useRef(false)
  const [pressing, setPressing] = useState(false)

  function cancelLongPress() {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (!onToggleSelect || event.pointerType === 'mouse') return
    pressFired.current = false
    cancelLongPress()
    // Suppresses text selection and the iOS callout while the finger is down.
    setPressing(true)
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null
      pressFired.current = true
      window.getSelection()?.removeAllRanges()
      navigator.vibrate?.(15)
      onToggleSelect()
    }, 450)
  }

  function endPress() {
    cancelLongPress()
    setPressing(false)
  }

  // A background refresh can remove the card mid-hold; do not fire on a dead card.
  useEffect(() => cancelLongPress, [])

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (pressTimer.current === null) return
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 6) cancelLongPress()
  }

  function handleClick(event: ReactMouseEvent<HTMLElement>) {
    if (pressFired.current) {
      pressFired.current = false
      return
    }
    if ((event.ctrlKey || event.metaKey) && onToggleSelect) {
      onToggleSelect()
      return
    }
    onOpen()
  }

  return (
    <article
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPress}
      onPointerCancel={endPress}
      onPointerLeave={endPress}
      onContextMenu={(event) => {
        if (pressing || pressFired.current) event.preventDefault()
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      draggable={canWorkOn && Boolean(onDragStart)}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      tabIndex={0}
      aria-label={`Open details for ${task.title}`}
      className={`group flex h-full min-h-[150px] cursor-pointer flex-col border bg-white p-4 shadow-sm transition hover:border-teal-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 sm:min-h-[176px] ${
        selected ? 'border-teal-400 ring-1 ring-teal-200' : 'border-slate-200'
      } ${dragging ? 'opacity-50' : ''} ${
        pressing ? 'select-none [-webkit-touch-callout:none]' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="bg-slate-100 px-1.5 py-0.5 text-xs font-bold tracking-[.08em] text-slate-500">
            {task.category}
          </span>
        </div>
        <span className={`flex items-center gap-1 text-[11px] font-bold ${priority.text}`}>
          <span className={`size-1.5 ${priority.dot}`} />
          {priority.label}
        </span>
      </div>

      <div className="mt-2 flex items-start gap-2">
        {!todo && (
          <span
            role="img"
            aria-label={done ? 'Done' : approval ? 'Waiting for approval' : 'Work in progress'}
            title={done ? 'Done' : approval ? 'Waiting for approval' : 'Work in progress'}
            className={`mt-0.5 grid size-4 shrink-0 place-items-center border ${
              done
                ? 'border-emerald-500 bg-emerald-500 text-white'
                : approval
                  ? 'border-sky-400 bg-sky-50 text-sky-600'
                  : 'border-amber-400 bg-amber-50 text-amber-500'
            }`}
          >
            {done ? (
              <Check size={10} />
            ) : approval ? (
              <Clock size={10} />
            ) : (
              <RefreshCw size={10} className="animate-spin [animation-duration:3s]" />
            )}
          </span>
        )}
        <h4
          className={`text-[13px] font-semibold leading-snug ${
            done ? 'text-slate-400 line-through' : 'text-slate-800'
          }`}
        >
          {task.title}
        </h4>
      </div>

      {task.description && !done && (
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
          {task.description}
        </p>
      )}

      {approval && !isLeader && (
        <p className="mt-2 border border-sky-100 bg-sky-50 px-2 py-1.5 text-[11px] font-semibold text-sky-700">
          Awaiting Leader approval
        </p>
      )}

      {task.status === 'progress' && task.revision && (
        <p className="mt-2 line-clamp-2 border border-amber-100 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-700">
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
              onClick={(event) => event.stopPropagation()}
              className="flex items-center gap-1.5 px-2 py-2 text-xs text-slate-500 hover:text-teal-700"
            >
              <Paperclip size={11} />
              {task.attachment.name}
            </a>
          )}
        </div>
      )}

      {approval && (task.submissions?.length ?? 0) > 0 && (
        <div className="mt-2 flex items-center gap-1.5 border border-sky-100 bg-sky-50 px-2 py-1.5 text-[11px] font-semibold text-sky-700">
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
              <span className="truncate text-xs text-slate-500">{first.name}</span>
              {assignees.length > 1 && (
                <span className="text-[11px] font-semibold text-slate-400">
                  +{assignees.length - 1}
                </span>
              )}
            </>
          )}
          {!first && <span className="text-xs text-slate-400">Unassigned</span>}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className={`deadline ${tone}`}>
            <Calendar size={9} />
            {formatShort(task.due)}
          </span>
          <div className="flex items-center">
            {!approval &&
              task.status !== 'todo' &&
              canWorkOn &&
              (task.status !== 'done' || isLeader) && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onMove(-1)
                }}
                aria-label={`Move ${task.title} back`}
                title={approval ? 'Send back for changes' : 'Move back'}
                className="grid size-8 place-items-center border border-slate-300 bg-white text-slate-500 shadow-sm transition hover:border-slate-400 hover:bg-slate-100 hover:text-slate-800"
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
                className="grid size-8 place-items-center border border-slate-300 bg-white text-slate-500 shadow-sm transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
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
