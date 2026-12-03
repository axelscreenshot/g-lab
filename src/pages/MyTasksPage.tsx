import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  GripVertical,
  Inbox,
  Paperclip,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import type {
  AppState,
  Member,
  PersonalTask,
  PersonalTaskColor,
  Priority,
  Room,
  Task,
} from '../types'
import { formatShort, isoDate, todayIso } from '../lib/date'
import { STATUS_LABEL, memberById } from '../lib/selectors'
import { useStore } from '../lib/store'
import { EmptyState, Modal } from '../components/ui'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const TASK_COLORS: {
  value: PersonalTaskColor
  label: string
  swatch: string
  task: string
  dot: string
}[] = [
  { value: 'teal', label: 'Teal', swatch: 'bg-teal-500', task: 'border-teal-200 bg-teal-50', dot: 'bg-teal-500' },
  { value: 'sky', label: 'Blue', swatch: 'bg-sky-500', task: 'border-sky-200 bg-sky-50', dot: 'bg-sky-500' },
  { value: 'emerald', label: 'Green', swatch: 'bg-emerald-500', task: 'border-emerald-200 bg-emerald-50', dot: 'bg-emerald-500' },
  { value: 'amber', label: 'Amber', swatch: 'bg-amber-500', task: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500' },
  { value: 'rose', label: 'Rose', swatch: 'bg-rose-500', task: 'border-rose-200 bg-rose-50', dot: 'bg-rose-500' },
  { value: 'violet', label: 'Violet', swatch: 'bg-violet-500', task: 'border-violet-200 bg-violet-50', dot: 'bg-violet-500' },
]

// Project tasks borrow their marker colour from the task's priority.
const PRIORITY_TONE: Record<Priority, { label: string; chip: string; dot: string }> = {
  high: { label: 'High', chip: 'border-rose-200 bg-rose-50', dot: 'bg-rose-500' },
  med: { label: 'Med', chip: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500' },
  low: { label: 'Low', chip: 'border-sky-200 bg-sky-50', dot: 'bg-sky-500' },
}
const PRIORITY_RANK: Record<Priority, number> = { high: 0, med: 1, low: 2 }

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function shiftMonth(cursor: Date, offset: number) {
  return new Date(cursor.getFullYear(), cursor.getMonth() + offset, 1)
}

/** Open tasks first, then alphabetical so a column never jumps around. */
function sortTasks(tasks: PersonalTask[]) {
  return [...tasks].sort(
    (a, b) => Number(a.done) - Number(b.done) || a.title.localeCompare(b.title),
  )
}

export function MyTasksPage({
  state,
  currentUser,
  onOpenRoom,
}: {
  state: AppState
  currentUser: Member
  onOpenRoom: (room: Room, taskId?: string) => void
}) {
  const { addMyTask, updateMyTask, deleteMyTask, submitForApproval } = useStore()
  const tasks = state.myTasks ?? []

  // Room tasks assigned to me, the queue that used to live in My activity.
  const myRooms = state.rooms.filter((room) => room.memberIds.includes(currentUser.id))
  const assigned = myRooms.flatMap((room) =>
    room.tasks
      .filter((task) => task.assignees.includes(currentUser.id))
      .map((task) => ({ room, task })),
  )
  const queue = assigned.filter((entry) => entry.task.status !== 'done')
  const statusCount = (status: Task['status']) =>
    assigned.filter((entry) => entry.task.status === status).length

  // Only project tasks assigned to me are mirrored on the calendar.
  const projectTasks = assigned

  const [cursor, setCursor] = useState(() => startOfMonth(new Date()))
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState<PersonalTaskColor>('teal')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null)
  const [due, setDue] = useState('')
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [projectTask, setProjectTask] = useState<{ room: Room; task: Task } | null>(null)
  const [moveTaskId, setMoveTaskId] = useState<string | null>(null)
  const [moveDate, setMoveDate] = useState('')
  const [pressingId, setPressingId] = useState<string | null>(null)
  const pressTimer = useRef<number | null>(null)
  const pressFired = useRef(false)

  // Image and video attachments preview from memory, before they are saved.
  useEffect(() => {
    if (!attachment || !/^(image|video)\//.test(attachment.type)) {
      setAttachmentPreview(null)
      return
    }
    const url = URL.createObjectURL(attachment)
    setAttachmentPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [attachment])

  // HTML5 drag does not fire on touch screens, so a held card opens a date picker.
  useEffect(
    () => () => {
      if (pressTimer.current !== null) window.clearTimeout(pressTimer.current)
    },
    [],
  )

  const today = todayIso()
  const open = tasks.filter((task) => !task.done).length
  const done = tasks.length - open

  const byDue = new Map<string, PersonalTask[]>()
  for (const task of tasks) {
    if (!task.due) continue
    byDue.set(task.due, [...(byDue.get(task.due) ?? []), task])
  }
  for (const [key, list] of byDue) byDue.set(key, sortTasks(list))

  const projectByDue = new Map<string, { room: Room; task: Task }[]>()
  for (const entry of projectTasks) {
    if (!entry.task.due) continue
    projectByDue.set(entry.task.due, [...(projectByDue.get(entry.task.due) ?? []), entry])
  }
  for (const [key, list] of projectByDue) {
    projectByDue.set(
      key,
      [...list].sort(
        (a, b) =>
          PRIORITY_RANK[a.task.priority] - PRIORITY_RANK[b.task.priority] ||
          a.task.title.localeCompare(b.task.title),
      ),
    )
  }

  const backlog = sortTasks(tasks.filter((task) => !task.due))
  const selectedTask = tasks.find((task) => task.id === selectedTaskId)
  const moveTask = tasks.find((task) => task.id === moveTaskId)
  const selectedColor = TASK_COLORS.find((option) => option.value === color) ?? TASK_COLORS[0]

  const first = startOfMonth(cursor)
  const gridStart = new Date(first)
  gridStart.setDate(first.getDate() - first.getDay())
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index)
    return { iso: isoDate(date), date, inMonth: date.getMonth() === cursor.getMonth() }
  })

  const monthPrefix = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
  const monthCount =
    tasks.filter((task) => task.due?.startsWith(monthPrefix)).length +
    projectTasks.filter((entry) => entry.task.due.startsWith(monthPrefix)).length
  const monthLabel = cursor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || saving) return
    setSaving(true)
    const result = await addMyTask({
      title: title.trim(),
      description,
      color,
      due: due || null,
      attachment,
    })
    setSaving(false)
    if (!result.ok) return
    setTitle('')
    setDescription('')
    setColor('teal')
    setAttachment(null)
    setDue('')
    setAdding(false)
  }

  async function moveTo(taskId: string, nextDue: string | null) {
    const task = tasks.find((item) => item.id === taskId)
    if (!task || (task.due ?? null) === nextDue) return
    await updateMyTask(taskId, { due: nextDue })
  }

  function handleDrop(event: DragEvent, nextDue: string | null) {
    event.preventDefault()
    setDragOver(null)
    setDragging(null)
    const taskId = event.dataTransfer.getData('text/plain')
    if (taskId) void moveTo(taskId, nextDue)
  }

  function cancelPress() {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
    setPressingId(null)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>, task: PersonalTask) {
    if (event.pointerType === 'mouse') return
    pressFired.current = false
    cancelPress()
    setPressingId(task.id)
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null
      pressFired.current = true
      window.getSelection()?.removeAllRanges()
      navigator.vibrate?.(15)
      setMoveTaskId(task.id)
      setMoveDate(task.due ?? '')
    }, 450)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (pressTimer.current === null) return
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 6) cancelPress()
  }

  async function applyMove() {
    if (!moveTask || !moveDate) return
    await updateMyTask(moveTask.id, { due: moveDate })
    setMoveTaskId(null)
  }

  async function clearDeadline() {
    if (!moveTask) return
    await updateMyTask(moveTask.id, { due: null })
    setMoveTaskId(null)
  }

  function openOnClick(task: PersonalTask) {
    // A long press already handled the gesture; do not also open the details.
    if (pressFired.current) {
      pressFired.current = false
      return
    }
    setSelectedTaskId(task.id)
  }

  function startDrag(event: DragEvent, task: PersonalTask) {
    event.dataTransfer.setData('text/plain', task.id)
    event.dataTransfer.effectAllowed = 'move'
    setDragging(task.id)
  }

  function deleteButton(task: PersonalTask, size: number) {
    return (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          void deleteMyTask(task.id)
        }}
        aria-label={`Delete ${task.title}`}
        title="Delete task"
        className="shrink-0 text-slate-400 opacity-60 transition hover:text-rose-600 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
      >
        <Trash2 size={size} />
      </button>
    )
  }

  function taskTitleButton(task: PersonalTask, className: string) {
    return (
      <button
        type="button"
        onClick={() => openOnClick(task)}
        aria-label={`View details for ${task.title}`}
        className={`min-w-0 truncate text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${className} ${
          task.done ? 'text-slate-400 line-through' : 'text-slate-700'
        }`}
      >
        {task.title}
      </button>
    )
  }

  function taskColor(task: PersonalTask) {
    return TASK_COLORS.find((option) => option.value === task.color) ?? TASK_COLORS[0]
  }

  return (
    <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-3 px-4 py-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] text-slate-500">
            {tasks.length
              ? `${open} open · ${done} done — drag a task onto a day, or hold it on a phone, to set its deadline.`
              : 'A private to-do list. Drag tasks onto the calendar (or hold one on a phone) to set the day they are due. Tasks assigned to you in your projects are mirrored here, colored by priority.'}
          </p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'To-do', value: statusCount('todo'), color: 'text-teal-600' },
          { label: 'In progress', value: statusCount('progress'), color: 'text-sky-600' },
          { label: 'Waiting approval', value: statusCount('approval'), color: 'text-sky-700' },
          { label: 'Completed', value: statusCount('done'), color: 'text-emerald-600' },
        ].map((stat) => (
          <div key={stat.label} className="border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-[.13em] text-slate-400">
              {stat.label}
            </p>
            <p className={`mt-1 text-xl font-extrabold tabular-nums ${stat.color}`}>{stat.value}</p>
          </div>
        ))}
      </section>

      <div className="grid min-h-0 gap-4 lg:h-[calc(100vh-9rem)] lg:min-h-[560px] lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setDragOver('backlog')
          }}
          onDragLeave={() => setDragOver((value) => (value === 'backlog' ? null : value))}
          onDrop={(event) => handleDrop(event, null)}
          className={`panel flex min-h-0 flex-col transition ${
            dragOver === 'backlog' ? 'ring-2 ring-inset ring-teal-400' : ''
          }`}
        >
          <div className="panel-head">
            <h3 className="panel-title">Backlog</h3>
            <span className="text-xs text-slate-400">{backlog.length} unscheduled</span>
          </div>
          <div className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            {backlog.map((task) => (
              <article
                key={task.id}
                draggable
                onDragStart={(event) => startDrag(event, task)}
                onDragEnd={() => setDragging(null)}
                onPointerDown={(event) => handlePointerDown(event, task)}
                onPointerMove={handlePointerMove}
                onPointerUp={cancelPress}
                onPointerCancel={cancelPress}
                onPointerLeave={cancelPress}
                onContextMenu={(event) => {
                  if (pressingId === task.id || pressFired.current) event.preventDefault()
                }}
                className={`group flex cursor-grab items-start gap-2 border border-slate-200 bg-white p-2.5 shadow-sm transition hover:border-teal-300 active:cursor-grabbing ${
                  dragging === task.id ? 'opacity-50' : ''
                } ${pressingId === task.id ? 'select-none [-webkit-touch-callout:none]' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1">
                    <span className={`size-2.5 shrink-0 rounded-full ${taskColor(task).dot}`} />
                    {taskTitleButton(task, 'text-xs font-semibold')}
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-400">Drag onto a day</p>
                </div>
                <GripVertical size={13} className="mt-0.5 shrink-0 text-slate-300" />
                {deleteButton(task, 12)}
              </article>
            ))}
            <button
              type="button"
              onClick={() => setAdding(true)}
              aria-label="Add task"
              title="Add task"
              className={`group flex w-full flex-col items-center justify-center gap-1.5 border border-dashed transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-500 ${
                backlog.length === 0
                  ? 'flex-1 border-slate-300 bg-slate-50/60 px-3 py-6 text-center hover:border-teal-400 hover:bg-teal-50/60'
                  : 'shrink-0 border-slate-200 bg-slate-50/40 py-2.5 hover:border-teal-400 hover:bg-teal-50/60'
              }`}
            >
              <Plus
                size={backlog.length === 0 ? 20 : 14}
                className="text-slate-400 transition group-hover:text-teal-600"
              />
              <span
                className={`text-[11px] leading-relaxed text-slate-400 transition group-hover:text-teal-700 ${
                  backlog.length === 0 ? 'font-semibold' : 'font-medium'
                }`}
              >
                {backlog.length === 0 ? 'No unscheduled tasks yet — click to add one' : 'Add task'}
              </span>
            </button>
          </div>
          <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-400">
            Drop a scheduled task here to remove its deadline.
          </p>
        </aside>

        <section className="panel flex min-h-0 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <CalendarDays size={15} className="text-teal-600" />
              <h3 className="text-sm font-bold text-slate-900">{monthLabel}</h3>
              <span className="text-[11px] text-slate-400">{monthCount} due this month</span>
              <span className="flex items-center gap-2 text-[10px] text-slate-400">
                {(['high', 'med', 'low'] as const).map((key) => (
                  <span key={key} className="flex items-center gap-1">
                    <span className={`size-1.5 ${PRIORITY_TONE[key].dot}`} />
                    {PRIORITY_TONE[key].label}
                  </span>
                ))}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCursor((value) => shiftMonth(value, -1))}
                aria-label="Previous month"
                className="ghost-btn"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setCursor(startOfMonth(new Date()))}
                className="secondary-btn"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setCursor((value) => shiftMonth(value, 1))}
                aria-label="Next month"
                className="ghost-btn"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/70">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-slate-400"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid min-h-[520px] flex-1 grid-cols-7 grid-rows-6 gap-px bg-slate-100 lg:min-h-0">
            {cells.map((cell) => {
              const list = byDue.get(cell.iso) ?? []
              const projectList = projectByDue.get(cell.iso) ?? []
              return (
                <div
                  key={cell.iso}
                  onDragOver={(event) => {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    setDragOver(cell.iso)
                  }}
                  onDragLeave={() => setDragOver((value) => (value === cell.iso ? null : value))}
                  onDrop={(event) => handleDrop(event, cell.iso)}
                  className={`flex min-h-0 flex-col gap-1 p-1.5 transition ${
                    cell.inMonth ? 'bg-white' : 'bg-slate-50/60'
                  } ${cell.iso === today ? 'relative z-10 ring-2 ring-inset ring-teal-500' : ''} ${
                    dragOver === cell.iso ? 'bg-teal-50 ring-2 ring-inset ring-teal-400' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`grid size-5 place-items-center text-[11px] font-bold tabular-nums ${
                        cell.iso === today
                          ? 'bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-600'
                          : cell.inMonth
                            ? 'text-slate-500'
                            : 'text-slate-300'
                      }`}
                    >
                      {cell.date.getDate()}
                    </span>
                  </div>
                  <div className="scrollbar-thin min-h-0 flex-1 space-y-1 overflow-y-auto">
                    {list.map((task) => (
                      <div
                        key={task.id}
                        draggable
                        onDragStart={(event) => startDrag(event, task)}
                        onDragEnd={() => setDragging(null)}
                        title={task.title}
                        onClick={() => openOnClick(task)}
                        onPointerDown={(event) => handlePointerDown(event, task)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={cancelPress}
                        onPointerCancel={cancelPress}
                        onPointerLeave={cancelPress}
                        onContextMenu={(event) => {
                          if (pressingId === task.id || pressFired.current) event.preventDefault()
                        }}
                        className={`group flex cursor-grab flex-col gap-0.5 border px-1 py-1 text-[11px] active:cursor-grabbing ${
                          task.done
                            ? 'border-slate-200 bg-slate-50'
                            : taskColor(task).task
                        } ${dragging === task.id ? 'opacity-50' : ''} ${
                          pressingId === task.id
                            ? 'select-none [-webkit-touch-callout:none]'
                            : ''
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1">
                          <span className={`size-2 shrink-0 rounded-full ${taskColor(task).dot}`} />
                          <span className="min-w-0 flex-1" />
                          {deleteButton(task, 10)}
                        </div>
                        {taskTitleButton(task, 'block w-full text-[10px] leading-tight')}
                      </div>
                    ))}
                    {projectList.map(({ room, task }) => {
                      const tone = PRIORITY_TONE[task.priority]
                      const roomDone = task.status === 'done'
                      return (
                        <button
                          key={`${room.id}-${task.id}`}
                          type="button"
                          onClick={() => setProjectTask({ room, task })}
                          title={`${task.title} · ${room.title} · ${tone.label} priority`}
                          className={`flex w-full flex-col gap-0.5 border px-1 py-1 text-left text-[10px] leading-tight transition hover:brightness-95 ${tone.chip} ${
                            roomDone ? 'opacity-60' : ''
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1">
                            <span className={`size-2 shrink-0 ${tone.dot}`} />
                            <span
                              className={`truncate font-semibold text-slate-600 ${
                                roomDone ? 'line-through' : ''
                              }`}
                            >
                              {task.title}
                            </span>
                          </span>
                          <span className="truncate pl-3 text-[9px] uppercase tracking-[.06em] text-slate-400">
                            {room.title}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3 className="panel-title">Open tasks</h3>
          <span className="text-xs text-slate-400">{queue.length} remaining</span>
        </div>
        <div className="divide-y divide-slate-100">
          {queue.map(({ room, task }) => (
            <AssignedTaskRow
              key={`${room.id}-${task.id}`}
              room={room}
              task={task}
              members={state.members}
              onOpen={() => onOpenRoom(room)}
              onSubmit={() => submitForApproval(room.id, task.id)}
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
      </section>

      {adding && (
        <Modal
          title="Add tasks"
          subtitle="New items start in the backlog until you drop them on a calendar day."
          width="md"
          onClose={() => setAdding(false)}
          footer={
            <>
              <button type="button" className="secondary-btn" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button
                type="submit"
                form="add-my-task"
                className="primary-btn"
                disabled={!title.trim() || saving}
              >
                <Plus size={13} />
                Add task
              </button>
            </>
          }
        >
          <form id="add-my-task" onSubmit={submit} className="space-y-3">
            <label className="block text-[11px] font-semibold text-slate-500">
              Task
              <input
                className="field mt-1"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Draft the HCI report"
                maxLength={120}
                autoFocus
              />
            </label>
            <label className="block text-[11px] font-semibold text-slate-500">
              Description (optional)
              <textarea
                className="field mt-1 min-h-24 resize-y"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Add task details"
                maxLength={2000}
                rows={3}
              />
            </label>
            <label className="block text-[11px] font-semibold text-slate-500">
              Deadline (optional)
              <input
                type="date"
                className="field mt-1"
                value={due}
                onChange={(event) => setDue(event.target.value)}
              />
            </label>
            <fieldset>
              <legend className="text-[11px] font-semibold text-slate-500">Marker color</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {TASK_COLORS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setColor(option.value)}
                    aria-label={`${option.label} marker`}
                    aria-pressed={color === option.value}
                    title={option.label}
                    className={`grid size-7 place-items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
                      color === option.value ? 'ring-2 ring-slate-700 ring-offset-2' : ''
                    }`}
                  >
                    <span className={`size-4 rounded-full ${option.swatch}`} />
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[10px] font-normal text-slate-400">
                Selected: {selectedColor.label}
              </p>
            </fieldset>
            <div className="block text-[11px] font-semibold text-slate-500">
              <label className="block">
                Attachment (optional)
                <input
                  type="file"
                  className="field mt-1 py-2 text-xs"
                  onChange={(event) => setAttachment(event.target.files?.[0] ?? null)}
                />
              </label>
              <span className="mt-1 block font-normal text-slate-400">
                Any file type, up to 8 MB.
              </span>
              {attachment && (
                <span className="mt-1 block break-all font-normal text-teal-700">
                  Selected: {attachment.name}
                </span>
              )}
            </div>
            {attachment && attachmentPreview && (
              <div className="border border-slate-200 bg-slate-50 p-1.5">
                {attachment.type.startsWith('video/') ? (
                  <video
                    src={attachmentPreview}
                    controls
                    preload="metadata"
                    className="max-h-56 w-full bg-black"
                  />
                ) : (
                  <img
                    src={attachmentPreview}
                    alt={attachment.name}
                    className="max-h-56 w-full object-contain"
                  />
                )}
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-slate-400">
              Leave the date empty to keep it in the backlog. Dragging a card onto a day sets its
              deadline, and dropping it back on the backlog clears it.
            </p>
          </form>
        </Modal>
      )}

      {projectTask && (
        <Modal
          title={projectTask.task.title}
          subtitle={projectTask.room.title}
          width="md"
          onClose={() => setProjectTask(null)}
          footer={
            <>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setProjectTask(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  const { room, task } = projectTask
                  setProjectTask(null)
                  onOpenRoom(room, task.id)
                }}
              >
                <ArrowRight size={13} />
                Open in project
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold tracking-[.06em] text-slate-500">
                {projectTask.task.category}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-bold text-slate-600">
                <span
                  className={`size-1.5 ${PRIORITY_TONE[projectTask.task.priority].dot}`}
                />
                {PRIORITY_TONE[projectTask.task.priority].label} priority
              </span>
              <span className="flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                <CalendarDays size={11} />
                {formatShort(projectTask.task.due)}
              </span>
              <span className="bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">
                {STATUS_LABEL[projectTask.task.status]}
              </span>
              <span className="text-[11px] font-semibold text-slate-400">
                {projectTask.task.points} pts
              </span>
            </div>
            <section>
              <h3 className="text-[11px] font-semibold text-slate-500">Description</h3>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                {projectTask.task.description || 'No description provided.'}
              </p>
            </section>
            <section>
              <h3 className="text-[11px] font-semibold text-slate-500">Assignees</h3>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {projectTask.task.assignees
                  .map((id) => memberById(state.members, id))
                  .filter((member): member is Member => Boolean(member))
                  .map((member) => (
                    <span
                      key={member.id}
                      className="border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600"
                    >
                      {member.name}
                    </span>
                  ))}
                {projectTask.task.assignees.length === 0 && (
                  <span className="text-[11px] text-slate-400">Unassigned</span>
                )}
              </div>
            </section>
            <p className="text-[11px] leading-relaxed text-slate-400">
              This task lives on the project board. Open the project to change its status, files or
              assignees.
            </p>
          </div>
        </Modal>
      )}

      {moveTask && (
        <Modal
          title={`Move “${moveTask.title}”`}
          subtitle="Pick the day this task is due."
          width="sm"
          onClose={() => setMoveTaskId(null)}
          footer={
            <>
              <button type="button" className="secondary-btn" onClick={() => setMoveTaskId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={!moveDate}
                onClick={() => void applyMove()}
              >
                Set deadline
              </button>
            </>
          }
        >
          <div className="space-y-3">
            <label className="block text-[11px] font-semibold text-slate-500">
              Deadline
              <input
                type="date"
                className="field mt-1"
                value={moveDate}
                onChange={(event) => setMoveDate(event.target.value)}
                autoFocus
              />
            </label>
            {moveTask.due && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => void clearDeadline()}
              >
                Remove deadline (back to Backlog)
              </button>
            )}
          </div>
        </Modal>
      )}

      {selectedTask && (
        <Modal
          title={selectedTask.title}
          subtitle="Task details"
          width="md"
          onClose={() => setSelectedTaskId(null)}
          footer={
            <>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setSelectedTaskId(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void updateMyTask(selectedTask.id, { done: !selectedTask.done })}
              >
                {selectedTask.done ? (
                  <>
                    <RotateCcw size={13} />
                    Mark as open
                  </>
                ) : (
                  <>
                    <Check size={13} />
                    Mark as done
                  </>
                )}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <section>
              <h3 className="text-[11px] font-semibold text-slate-500">Description</h3>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                {selectedTask.description || 'No description provided.'}
              </p>
            </section>
            <section>
              <h3 className="text-[11px] font-semibold text-slate-500">Attachment</h3>
              {selectedTask.attachment ? (
                <div className="mt-1 space-y-2">
                  {selectedTask.attachment.type.startsWith('image/') && (
                    <a
                      href={selectedTask.attachment.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block"
                    >
                      <img
                        src={selectedTask.attachment.url}
                        alt={selectedTask.attachment.name}
                        loading="lazy"
                        className="max-h-72 w-full border border-slate-200 bg-slate-50 object-contain"
                      />
                    </a>
                  )}
                  {selectedTask.attachment.type.startsWith('video/') && (
                    <video
                      src={selectedTask.attachment.url}
                      controls
                      preload="metadata"
                      className="max-h-72 w-full border border-slate-200 bg-black"
                    />
                  )}
                  <a
                    href={selectedTask.attachment.url}
                    download={selectedTask.attachment.name}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:underline"
                  >
                    <FileText size={15} />
                    <span className="break-all">{selectedTask.attachment.name}</span>
                    <Paperclip size={13} className="shrink-0" />
                  </a>
                </div>
              ) : (
                <p className="mt-1 text-sm text-slate-400">No attachment.</p>
              )}
            </section>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AssignedTaskRow({
  room,
  task,
  members,
  onOpen,
  onSubmit,
}: {
  room: Room
  task: Task
  members: Member[]
  onOpen: () => void
  onSubmit: () => void
}) {
  const assignee = memberById(members, task.assignees[0] ?? '')
  return (
    <div className="flex items-start justify-between gap-3 px-5 py-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span
            className={`size-1.5 shrink-0 ${
              task.status === 'progress'
                ? 'bg-amber-500'
                : task.status === 'approval'
                  ? 'bg-sky-500'
                  : 'bg-slate-300'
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
          <span className="border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">
            {formatShort(task.due)} · 23:59 WIB
          </span>
          <span className="bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">
            {STATUS_LABEL[task.status]}
          </span>
          <span className="truncate text-[11px] text-slate-400">{room.title}</span>
        </div>
        {assignee && (
          <p className="mt-1 pl-3.5 text-[11px] text-slate-400">Assigned to {assignee.name}</p>
        )}
      </div>
      {task.status === 'approval' ? (
        <span className="shrink-0 border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700">
          Awaiting approval
        </span>
      ) : task.status === 'progress' && (task.submissions?.length ?? 0) > 0 ? (
        <button type="button" onClick={onSubmit} className="secondary-btn shrink-0">
          <Check size={13} />
          Submit
        </button>
      ) : task.status === 'progress' ? (
        <span
          className="shrink-0 border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-400"
          title="Attach work in the task before submitting for approval"
        >
          Attach work first
        </span>
      ) : null}
    </div>
  )
}
