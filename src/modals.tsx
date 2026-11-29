import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  LogOut,
  Paperclip,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react'
import type { Category, Member, Priority, Room, Task, TaskAttachment } from './types'
import { useStore } from './lib/store'
import { addDays, dueTone, formatShort, formatLong } from './lib/date'
import { generateRoomCode } from './lib/code'
import { copyText } from './lib/clipboard'
import { readImageAttachment } from './lib/attachment'
import {
  PRIORITY_META,
  STATUS_META,
  contribution,
  memberById,
  roomProgress,
  taskRecap,
} from './lib/selectors'
import { AiPlaceholder, Avatar, Modal, ProgressBar } from './components/ui'

/* ------------------------------------------------------------------ rooms */

export function CreateRoomModal({
  existingCodes,
  onClose,
  onCreated,
}: {
  existingCodes: string[]
  onClose: () => void
  onCreated: (roomId: string) => void
}) {
  const { createRoom, notify } = useStore()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const code = useMemo(() => generateRoomCode(existingCodes), [existingCodes])

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const result = createRoom({ title, description, code })
    if (!result.ok || !result.roomId) {
      setError(result.error ?? 'Could not create the room.')
      return
    }
    onCreated(result.roomId)
  }

  async function copyCode() {
    const ok = await copyText(code)
    notify(ok ? `Room code ${code} copied!` : 'Could not copy the room code.')
  }

  return (
    <Modal
      title="Create a project room"
      subtitle="Set up a shared workspace for your team."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Cancel
          </button>
          <button type="submit" form="create-room-form" className="primary-btn">
            Create room
          </button>
        </>
      }
    >
      <form id="create-room-form" className="space-y-4" onSubmit={handleSubmit}>
        <label className="field-label">
          Project title
          <input
            className="field"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Capstone Final Report"
            maxLength={70}
          />
        </label>

        <label className="field-label">
          Project description
          <textarea
            className="field min-h-[76px] resize-y"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What is this room for?"
            maxLength={180}
          />
        </label>

        <div>
          <span className="field-label">Room code</span>
          <div className="mt-1.5 flex items-stretch border border-slate-200 bg-slate-50">
            <span className="flex flex-1 items-center px-3 text-sm font-bold tracking-[.08em] text-slate-700">
              {code}
            </span>
            <button
              type="button"
              onClick={copyCode}
              className="flex items-center gap-1.5 border-l border-slate-200 bg-white px-3 text-[10px] font-bold text-teal-700 transition hover:bg-teal-50"
            >
              <Copy size={12} />
              Copy
            </button>
          </div>
          <p className="mt-2 text-[10px] text-slate-400">
            Share this code with up to 9 teammates.
          </p>
        </div>

        {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
      </form>
    </Modal>
  )
}

export function JoinRoomModal({
  onClose,
  onJoined,
}: {
  onClose: () => void
  onJoined: (roomId: string) => void
}) {
  const { joinRoom } = useStore()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const result = joinRoom(code)
    if (!result.ok || !result.roomId) {
      setError(result.error ?? 'Could not join that room.')
      return
    }
    onJoined(result.roomId)
  }

  return (
    <Modal
      title="Join a project room"
      subtitle="Enter the code shared by your project leader."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Cancel
          </button>
          <button type="submit" form="join-room-form" className="primary-btn">
            Join workspace
          </button>
        </>
      }
    >
      <form id="join-room-form" className="space-y-4" onSubmit={handleSubmit}>
        <label className="field-label">
          Room code
          <input
            className="field font-bold uppercase tracking-[.18em]"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="GLAB-XXXX"
            maxLength={14}
            autoFocus
          />
        </label>
        {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
        <p className="text-[10px] leading-relaxed text-slate-400">
          Demo tip: the seeded rooms use <strong>GLAB-4KD1</strong>, <strong>GLAB-7QW3</strong> and{' '}
          <strong>GLAB-2NPL</strong> if you sign in with a different account.
        </p>
      </form>
    </Modal>
  )
}

/* ------------------------------------------------------------------- tasks */

const CATEGORIES: Category[] = ['DOCS', 'CODE', 'DESIGN', 'SLIDES', 'OTHER']
const PRIORITIES: Priority[] = ['high', 'med', 'low']

export function AddTaskModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { addTask } = useStore()
  const [tab, setTab] = useState<'manual' | 'ai'>('manual')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('med')
  const [category, setCategory] = useState<Category>('DOCS')
  const [attachment, setAttachment] = useState<TaskAttachment | null>(null)
  const [attachmentError, setAttachmentError] = useState('')
  const [readingFile, setReadingFile] = useState(false)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return
    addTask(room.id, {
      title,
      description,
      category,
      priority,
      points: 2,
      attachment: attachment ?? undefined,
    })
    onClose()
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setAttachmentError('Only image files can be attached for now.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setAttachmentError('That image is larger than 8 MB. Pick a smaller one.')
      return
    }
    setAttachmentError('')
    setReadingFile(true)
    try {
      setAttachment(await readImageAttachment(file))
    } catch {
      setAttachmentError('Could not read that image. Try another file.')
    } finally {
      setReadingFile(false)
    }
  }

  return (
    <Modal
      title="Add a new to-do"
      subtitle="Create tasks manually or let mock AI suggest a complete task list."
      onClose={onClose}
      footer={
        tab === 'manual' ? (
          <>
            <button type="button" onClick={onClose} className="secondary-btn">
              Cancel
            </button>
            <button
              type="submit"
              form="add-task-form"
              disabled={!title.trim()}
              className="primary-btn"
            >
              <ArrowRight size={14} />
              Add to board
            </button>
          </>
        ) : (
          <button type="button" onClick={onClose} className="secondary-btn">
            Close
          </button>
        )
      }
    >
      <div className="-mt-1 mb-4 flex border-b border-slate-200">
        <button
          type="button"
          onClick={() => setTab('manual')}
          className={`border border-b-0 px-4 py-2 text-[10px] font-bold ${
            tab === 'manual'
              ? 'border-teal-200 bg-teal-50 text-teal-700'
              : 'border-transparent text-slate-400'
          }`}
        >
          Manual task
        </button>
        <button
          type="button"
          onClick={() => setTab('ai')}
          className={`border border-b-0 px-4 py-2 text-[10px] font-bold ${
            tab === 'ai'
              ? 'border-teal-200 bg-teal-50 text-teal-700'
              : 'border-transparent text-slate-400'
          }`}
        >
          AI task ideas
        </button>
      </div>

      {tab === 'manual' ? (
        <form id="add-task-form" className="space-y-4" onSubmit={handleSubmit}>
          <label className="field-label">
            To-do title
            <input
              className="field"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What needs to get done?"
              maxLength={90}
              autoFocus
            />
          </label>

          <label className="field-label">
            Description
            <textarea
              className="field min-h-[70px] resize-y"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Add context, links or acceptance notes (optional)"
              maxLength={300}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label">
              Priority
              <select
                className="field"
                value={priority}
                onChange={(event) => setPriority(event.target.value as Priority)}
              >
                {PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {PRIORITY_META[value].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-label">
              Category
              <select
                className="field"
                value={category}
                onChange={(event) => setCategory(event.target.value as Category)}
              >
                {CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span className="field-label">Attachment (optional)</span>
            {attachment ? (
              <div className="mt-1.5 border border-slate-200 bg-slate-50 p-2">
                {attachment.dataUrl && (
                  <img
                    src={attachment.dataUrl}
                    alt={attachment.name}
                    className="max-h-44 w-full object-contain"
                  />
                )}
                <div className="mt-2 flex items-center gap-2">
                  <Paperclip size={12} className="shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate text-[11px] text-slate-600">
                    {attachment.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="text-[10px] font-bold text-rose-600 transition hover:text-rose-700"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <label className="mt-1.5 flex cursor-pointer items-center gap-2 border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500 transition hover:border-teal-300">
                <Paperclip size={13} />
                {readingFile ? 'Processing image…' : 'Choose an image'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFile}
                />
              </label>
            )}
            {attachmentError && (
              <p className="mt-1.5 text-[10px] font-semibold text-rose-600">{attachmentError}</p>
            )}
            <p className="mt-1.5 text-[10px] text-slate-400">
              Images are compressed and saved with the task in this browser.
            </p>
          </div>

          <p className="border border-slate-200 bg-slate-50 px-3 py-2 text-[10px] text-slate-500">
            Added to To-do by you · Due {formatShort(addDays(5))} · 23:59 WIB
          </p>
        </form>
      ) : (
        <div className="space-y-4">
          <AiPlaceholder
            title="AI task generation is not connected yet"
            description="This tab will turn meeting notes into a To-do list once an AI provider is connected. Nothing is generated in this build."
            bullet="Placeholder feature — use the Manual task tab to add work right now."
          />
          <div className="space-y-3 opacity-60">
            <label className="field-label">
              Member notes
              <textarea
                className="field min-h-[70px]"
                disabled
                placeholder="Paste meeting notes, chat messages or requirements…"
              />
            </label>
            <label className="field-label">
              How many tasks?
              <select className="field" disabled defaultValue="3">
                <option value="3">3 tasks</option>
                <option value="4">4 tasks</option>
                <option value="5">5 tasks</option>
              </select>
            </label>
            <button type="button" disabled className="primary-btn w-full">
              <Sparkles size={14} />
              Generate with AI
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function AiSplitModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state } = useStore()
  const todo = room.tasks.filter((task) => task.status === 'todo')

  return (
    <Modal
      title="AI-Assisted Task Split"
      subtitle="Mock AI balances skill fit, availability, and current workload."
      onClose={onClose}
      width="xl"
      bodyClassName="px-0 py-0"
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Cancel
          </button>
          <button type="button" disabled className="primary-btn">
            <Sparkles size={14} />
            Distribute tasks
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-100 bg-teal-50/60 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center bg-white text-teal-600 shadow-sm">
            <Sparkles size={16} />
          </span>
          <div>
            <p className="text-xs font-bold text-slate-900">G-Lab Intelligence</p>
            <p className="text-[8px] font-bold uppercase tracking-[.14em] text-slate-400">
              Fairness-aware planning engine
            </p>
          </div>
        </div>
        <span className="border border-slate-300 bg-white px-2 py-1 text-[9px] font-bold uppercase tracking-[.1em] text-slate-500">
          Not connected
        </span>
      </div>

      <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
        {['Add context', 'Review split', 'Confirm'].map((step, index) => (
          <div key={step} className="flex flex-1 items-center gap-2">
            <span
              className={`grid size-5 shrink-0 place-items-center text-[9px] font-bold ${
                index === 0 ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'
              }`}
            >
              {index + 1}
            </span>
            <span
              className={`text-[10px] font-semibold ${
                index === 0 ? 'text-slate-700' : 'text-slate-400'
              }`}
            >
              {step}
            </span>
            {index < 2 && <span className="hidden flex-1 border-t border-slate-200 sm:block" />}
          </div>
        ))}
      </div>

      <div className="px-5 py-4">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-400">
            Available To-do tasks
          </p>
          <span className="text-[10px] font-semibold text-slate-400">{todo.length} selected</span>
        </div>

        <div className="mt-2 space-y-1.5">
          {todo.map((task) => {
            const assignee = memberById(state.members, task.assignees[0] ?? '')
            return (
              <div
                key={task.id}
                className="flex items-center gap-2 border border-slate-200 bg-white px-3 py-2 opacity-70"
              >
                <span className="grid size-3.5 place-items-center bg-teal-600 text-white">
                  <Check size={9} />
                </span>
                <span className="flex-1 truncate text-[11px] font-semibold text-slate-700">
                  {task.title}
                </span>
                <span className="text-[9px] text-slate-400">Current: {assignee?.name ?? '—'}</span>
                <span className="flex items-center gap-1 text-[9px] text-slate-400">
                  <Calendar size={9} />
                  {formatShort(task.due)}
                </span>
              </div>
            )
          })}
          {todo.length === 0 && (
            <p className="border border-dashed border-slate-300 px-3 py-4 text-center text-[10px] text-slate-400">
              No To-do tasks in this room yet.
            </p>
          )}
        </div>

        <div className="mt-4">
          <label className="field-label">
            Member notes
            <textarea
              className="field min-h-[70px] opacity-60"
              disabled
              defaultValue={
                'Yosua — strong in slides and visual storytelling\nRafael — available after Wednesday\nIhsan — owns the technical implementation'
              }
            />
          </label>
        </div>

        <div className="mt-4">
          <AiPlaceholder
            title="The distribution engine is a placeholder"
            description="This dialog keeps the product flow visible, but no AI provider is connected yet. Task assignments cannot be generated or applied in this build."
            bullet="When an AI integration is added, this step will propose a balanced split and update the board."
          />
        </div>
      </div>
    </Modal>
  )
}

export function RecapModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state, notify } = useStore()
  const recap = taskRecap(room, state.members)
  const progress = roomProgress(room)
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    const ok = await copyText(recap)
    if (ok) {
      setCopied(true)
      notify('Recap copied to clipboard!')
      window.setTimeout(() => setCopied(false), 2000)
    } else {
      notify('Could not copy the recap.')
    }
  }

  return (
    <Modal
      title="One-Click Recap"
      subtitle="Ready to paste into WhatsApp, Discord, or your group chat."
      onClose={onClose}
      width="xl"
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Close
          </button>
          <button type="button" onClick={handleCopy} className="primary-btn">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy to clipboard'}
          </button>
        </>
      }
    >
      <div className="flex items-center gap-2 border border-emerald-200 bg-emerald-50 px-3 py-2.5">
        <span className="grid size-5 place-items-center bg-emerald-500 text-white">
          <Check size={11} />
        </span>
        <div>
          <p className="text-[11px] font-bold text-emerald-900">Smart summary ready</p>
          <p className="text-[10px] text-emerald-700">
            {room.tasks.filter((task) => task.status !== 'done').length} incomplete tasks ·{' '}
            {progress.done} done · sorted by status and deadline
          </p>
        </div>
      </div>

      <pre className="mt-4 max-h-[46vh] overflow-y-auto whitespace-pre-wrap border border-slate-200 bg-slate-50 p-4 font-sans text-[11px] leading-relaxed text-slate-700">
        {recap}
      </pre>

      <div className="mt-3">
        <ProgressBar value={progress.pct} barClassName="bg-emerald-500" />
        <p className="mt-1.5 text-[10px] text-slate-400">
          Recap generated from the live board · {formatLong(room.deadline)} deadline
        </p>
      </div>
    </Modal>
  )
}

export function MembersModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state, currentUser } = useStore()
  const members = room.memberIds
    .map((id) => memberById(state.members, id))
    .filter((m): m is Member => Boolean(m))
  const contrib = contribution(room, state.members)

  return (
    <Modal
      title="Project participants"
      subtitle={`${members.length} active member${members.length === 1 ? '' : 's'} in this workspace`}
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className="secondary-btn">
          Close
        </button>
      }
    >
      <ul className="space-y-2">
        {members.map((member) => {
          const share = contrib.rows.find((row) => row.member.id === member.id)
          return (
            <li
              key={member.id}
              className="flex items-center gap-3 border border-slate-200 px-3 py-2.5"
            >
              <Avatar member={member} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-[11px] font-bold text-slate-800">
                  {member.name}
                  {member.id === currentUser?.id && (
                    <span className="bg-teal-50 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[.1em] text-teal-700">
                      You
                    </span>
                  )}
                  {room.ownerId === member.id && (
                    <span className="bg-slate-100 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[.1em] text-slate-500">
                      Leader
                    </span>
                  )}
                </p>
                <p className="truncate text-[10px] text-slate-400">{member.role}</p>
              </div>
              <div className="text-right">
                <p className="flex items-center gap-1 text-[9px] font-bold text-emerald-600">
                  <span className="size-1.5 bg-emerald-500" />
                  Active
                </p>
                <p className="mt-0.5 text-[9px] text-slate-400">{share?.pct ?? 0}% of done</p>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="mt-4 flex items-center gap-2 border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10px] text-slate-500">
        <Users size={13} />
        Share code <strong className="font-bold tracking-[.08em] text-slate-700">{room.code}</strong>{' '}
        to invite teammates.
      </div>
    </Modal>
  )
}

export function TaskDetailModal({
  roomId,
  task,
  members,
  onClose,
}: {
  roomId: string
  task: Task
  members: Member[]
  onClose: () => void
}) {
  const { deleteTask } = useStore()
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const assignees = task.assignees
    .map((id) => memberById(members, id))
    .filter((m): m is Member => Boolean(m))
  const done = task.status === 'done'
  const inProgress = task.status === 'progress'
  const priority = PRIORITY_META[task.priority]
  const tone = dueTone(task.due, done)

  if (confirmingDelete) {
    return (
      <Modal
        title="Delete this to-do?"
        subtitle="This action cannot be undone."
        width="md"
        onClose={() => setConfirmingDelete(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="secondary-btn"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                deleteTask(roomId, task.id)
                onClose()
              }}
              className="flex items-center gap-1.5 bg-rose-600 px-3.5 py-2 text-[11px] font-bold text-white transition hover:bg-rose-700"
            >
              <Trash2 size={13} />
              Delete to-do
            </button>
          </>
        }
      >
        <div className="flex items-start gap-3 border border-rose-200 bg-rose-50 px-3 py-3">
          <span className="grid size-7 shrink-0 place-items-center text-rose-600">
            <Trash2 size={14} />
          </span>
          <div>
            <p className="text-[12px] font-bold text-rose-900">{task.title}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-rose-700">
              This task, its description and its attachment will be permanently removed from the board.
            </p>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title={task.title}
      subtitle={`${task.category} · Due ${formatLong(task.due)} · 23:59 WIB`}
      width="2xl"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            title="Delete task"
            aria-label="Delete task"
            className="mr-auto grid size-8 place-items-center border border-rose-200 bg-white text-rose-600 transition hover:bg-rose-50"
          >
            <Trash2 size={14} />
          </button>
          <button type="button" onClick={onClose} className="secondary-btn">
            Close
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="bg-slate-100 px-2 py-1 text-[9px] font-bold tracking-[.08em] text-slate-500">
          {task.category}
        </span>
        <span className={`flex items-center gap-1 text-[9px] font-bold ${priority.text}`}>
          <span className={`size-1.5 ${priority.dot}`} />
          {priority.label}
        </span>
        <span
          className={`flex items-center gap-1 border px-2 py-1 text-[9px] font-bold ${
            done
              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : inProgress
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-slate-200 bg-white text-slate-500'
          }`}
        >
          {done ? (
            <Check size={10} />
          ) : inProgress ? (
            <RefreshCw size={10} />
          ) : (
            <span className="size-2 border border-slate-400" />
          )}
          {done ? 'Done' : inProgress ? 'Work in progress' : 'To-do'}
        </span>
        <span className={`deadline ${tone}`}>
          <Calendar size={9} />
          {formatShort(task.due)}
        </span>
      </div>

      <div className="mt-5">
        <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">Description</p>
        {task.description ? (
          <p className="mt-2 whitespace-pre-wrap break-words border border-slate-200 bg-slate-50 p-3 text-[12px] leading-relaxed text-slate-700">
            {task.description}
          </p>
        ) : (
          <p className="mt-2 border border-dashed border-slate-200 px-3 py-2 text-[11px] text-slate-400">
            No description added.
          </p>
        )}
      </div>

      {task.attachment && (
        <div className="mt-5">
          <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
            Attachment
          </p>
          {task.attachment.dataUrl ? (
            <img
              src={task.attachment.dataUrl}
              alt={task.attachment.name}
              className="mt-2 max-h-[55vh] w-full border border-slate-200 bg-slate-50 object-contain"
            />
          ) : (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
              <Paperclip size={12} />
              {task.attachment.name}
            </p>
          )}
          <p className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-400">
            <Paperclip size={10} />
            {task.attachment.name}
          </p>
        </div>
      )}

      <div className="mt-5">
        <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
          Assigned to
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {assignees.map((member) => (
            <span
              key={member.id}
              className="flex items-center gap-1.5 border border-slate-200 py-1 pl-1 pr-2.5 text-[10px] font-semibold text-slate-600"
            >
              <Avatar member={member} size="sm" />
              {member.name}
            </span>
          ))}
          {assignees.length === 0 && (
            <p className="text-[11px] text-slate-400">Unassigned</p>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function TasksModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state } = useStore()
  const progress = roomProgress(room)

  return (
    <Modal
      title="All tasks"
      subtitle={`${progress.done} of ${progress.total} tasks complete in ${room.title}`}
      onClose={onClose}
      width="xl"
      footer={
        <button type="button" onClick={onClose} className="secondary-btn">
          Close
        </button>
      }
    >
      <div className="space-y-5">
        {STATUS_META.map((column) => {
          const tasks = room.tasks.filter((task) => task.status === column.id)
          return (
            <div key={column.id}>
              <div className="flex items-center gap-1.5">
                <span className={`size-1.5 ${column.dot}`} />
                <p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">
                  {column.label} · {tasks.length}
                </p>
              </div>
              <ul className="mt-2 divide-y divide-slate-100 border border-slate-200">
                {tasks.map((task) => {
                  const assignee = memberById(state.members, task.assignees[0] ?? '')
                  return (
                    <li key={task.id} className="flex items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-700">
                        {task.title}
                      </span>
                      <span className="text-[9px] text-slate-400">{assignee?.name ?? '—'}</span>
                      <span className="flex w-16 items-center justify-end gap-1 text-[9px] text-slate-400">
                        <Calendar size={9} />
                        {formatShort(task.due)}
                      </span>
                    </li>
                  )
                })}
                {tasks.length === 0 && (
                  <li className="px-3 py-3 text-[10px] text-slate-400">No tasks.</li>
                )}
              </ul>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { state, currentUser, signOut, notify } = useStore()
  if (!currentUser) return null
  const account = state.accounts.find((a) => a.memberId === currentUser.id)
  const rooms = state.rooms.filter((room) => room.memberIds.includes(currentUser.id))

  return (
    <Modal
      title="Settings"
      subtitle="Your G-Lab profile in this workspace."
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              signOut()
              onClose()
            }}
            className="primary-btn"
          >
            <LogOut size={14} />
            Log out
          </button>
        </>
      }
    >
      <div className="flex items-center gap-3 border border-slate-200 p-4">
        <Avatar member={currentUser} size="xl" />
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold text-slate-900">{currentUser.name}</p>
          <p className="truncate text-[10px] text-slate-400">{account?.email}</p>
          <p className="mt-1 text-[9px] font-bold uppercase tracking-[.12em] text-teal-700">
            {currentUser.role}
          </p>
        </div>
      </div>

      <dl className="mt-4 divide-y divide-slate-100 border border-slate-200">
        <div className="flex items-center justify-between px-4 py-2.5">
          <dt className="text-[10px] text-slate-400">Username</dt>
          <dd className="text-[11px] font-semibold text-slate-700">{account?.username}</dd>
        </div>
        <div className="flex items-center justify-between px-4 py-2.5">
          <dt className="text-[10px] text-slate-400">Active rooms</dt>
          <dd className="text-[11px] font-semibold text-slate-700">{rooms.length}</dd>
        </div>
        <div className="flex items-center justify-between px-4 py-2.5">
          <dt className="text-[10px] text-slate-400">Storage</dt>
          <dd className="text-[11px] font-semibold text-slate-700">This browser</dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={async () => {
          const ok = await copyText(JSON.stringify({ rooms: rooms.map((r) => r.code) }, null, 2))
          notify(ok ? 'Room codes copied' : 'Could not copy room codes')
        }}
        className="secondary-btn mt-4 w-full"
      >
        <Copy size={13} />
        Copy my room codes
      </button>

      <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
        This prototype keeps accounts, rooms and tasks in local storage on this device. Editing
        your profile and cloud sync arrive with the backend.
      </p>
    </Modal>
  )
}

