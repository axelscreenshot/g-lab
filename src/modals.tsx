import { useState, type ChangeEvent, type FormEvent } from 'react'
import {
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  History,
  LogOut,
  MessageSquare,
  Paperclip,
  Pencil,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react'
import type { Category, Member, Priority, Room, Task } from './types'
import { useStore } from './lib/store'
import {
  canDeleteComment,
  canDeleteSubmission,
  canDeleteTask,
  canSubmitWork,
} from './lib/permissions'
import { addDays, dueTone, formatShort, formatLong } from './lib/date'
import { copyText } from './lib/clipboard'
import {
  PRIORITY_META,
  STATUS_LABEL,
  STATUS_META,
  contribution,
  memberById,
  roomProgress,
  taskRecap,
} from './lib/selectors'
import { AiPlaceholder, Avatar, Modal, ProgressBar } from './components/ui'

/* ------------------------------------------------------------------ rooms */

export function CreateRoomModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (roomId: string) => void
}) {
  const { createRoom } = useStore()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const result = await createRoom({ title, description })
    setBusy(false)
    if (!result.ok || !result.roomId) {
      setError(result.error ?? 'Could not create the room.')
      return
    }
    onCreated(result.roomId)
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
          <button type="submit" form="create-room-form" disabled={busy} className="primary-btn">
            {busy ? 'Creating…' : 'Create room'}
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

        <div className="border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10px] leading-relaxed text-slate-500">
          A unique room code is generated when the room is created. Share it with teammates to
          invite them.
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

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError('')
    const result = await joinRoom(code)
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
  const { addTask, state } = useStore()
  const [tab, setTab] = useState<'manual' | 'ai'>('manual')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<Priority>('med')
  const [category, setCategory] = useState<Category>('DOCS')
  const [due, setDue] = useState(() => addDays(5))
  const [points, setPoints] = useState(2)
  const [assignees, setAssignees] = useState<string[]>([])
  const [attachment, setAttachment] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [attachmentError, setAttachmentError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const candidates = room.memberIds
    .map((id) => memberById(state.members, id))
    .filter((member): member is Member => Boolean(member))

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || busy) return
    setError('')
    setBusy(true)
    const result = await addTask(room.id, {
      title,
      description,
      category,
      priority,
      points,
      due,
      assignees: assignees.length ? assignees : undefined,
      attachment: attachment ?? undefined,
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'Could not add the task.')
      return
    }
    onClose()
  }

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 8 * 1024 * 1024) {
      setAttachmentError('That file is larger than 8 MB. Pick a smaller one.')
      return
    }
    setAttachmentError('')
    if (preview) URL.revokeObjectURL(preview)
    setAttachment(file)
    setPreview(file.type.startsWith('image/') ? URL.createObjectURL(file) : '')
  }

  function clearAttachment() {
    if (preview) URL.revokeObjectURL(preview)
    setPreview('')
    setAttachment(null)
  }

  function toggleAssignee(id: string) {
    setAssignees((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    )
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
              disabled={!title.trim() || busy}
              className="primary-btn"
            >
              <ArrowRight size={14} />
              {busy ? 'Adding…' : 'Add to board'}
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

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label">
              Due date
              <input
                className="field"
                type="date"
                value={due}
                onChange={(event) => setDue(event.target.value)}
              />
            </label>
            <label className="field-label">
              Points (1–10)
              <input
                className="field"
                type="number"
                min={1}
                max={10}
                value={points}
                onChange={(event) =>
                  setPoints(Math.min(10, Math.max(1, Number(event.target.value) || 1)))
                }
              />
            </label>
          </div>

          <div>
            <span className="field-label">Assignees</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {candidates.map((member) => {
                const selected = assignees.includes(member.id)
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => toggleAssignee(member.id)}
                    className={`flex items-center gap-1.5 border px-2 py-1 text-[10px] font-semibold transition ${
                      selected
                        ? 'border-teal-300 bg-teal-50 text-teal-700'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    <Avatar member={member} size="sm" />
                    {member.name}
                  </button>
                )
              })}
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">
              Leave empty to assign the task to yourself.
            </p>
          </div>

          <div>
            <span className="field-label">Attachment (optional)</span>
            {attachment ? (
              <div className="mt-1.5 border border-slate-200 bg-slate-50 p-2">
                {preview && (
                  <img
                    src={preview}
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
                    onClick={clearAttachment}
                    className="text-[10px] font-bold text-rose-600 transition hover:text-rose-700"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              <label className="mt-1.5 flex cursor-pointer items-center gap-2 border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500 transition hover:border-teal-300">
                <Paperclip size={13} />
                Choose a file
                <input type="file" className="hidden" onChange={handleFile} />
              </label>
            )}
            {attachmentError && (
              <p className="mt-1.5 text-[10px] font-semibold text-rose-600">{attachmentError}</p>
            )}
            <p className="mt-1.5 text-[10px] text-slate-400">
              Files up to 8 MB are uploaded to the project server.
            </p>
          </div>

          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}

          <p className="border border-slate-200 bg-slate-50 px-3 py-2 text-[10px] text-slate-500">
            Added to To-do · Due {formatShort(due)} · {points} pts · 23:59 WIB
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
  isLeader,
  onClose,
}: {
  roomId: string
  task: Task
  members: Member[]
  isLeader: boolean
  onClose: () => void
}) {
  const {
    deleteTask,
    submitWork,
    submitForApproval,
    currentUser,
    moveTask,
    requestRevision,
    addComment,
    deleteComment,
    deleteSubmission,
  } = useStore()
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [revisionOpen, setRevisionOpen] = useState(false)
  const [revisionNote, setRevisionNote] = useState('')
  const [revisionError, setRevisionError] = useState('')
  const [commentBody, setCommentBody] = useState('')
  const [commentError, setCommentError] = useState('')
  const [posting, setPosting] = useState(false)
  const [confirmingFileId, setConfirmingFileId] = useState<string | null>(null)
  const [removingFileId, setRemovingFileId] = useState<string | null>(null)
  const revision = task.revision
  const assignees = task.assignees
    .map((id) => memberById(members, id))
    .filter((m): m is Member => Boolean(m))
  const done = task.status === 'done'
  const inProgress = task.status === 'progress'
  const approval = task.status === 'approval'
  const priority = PRIORITY_META[task.priority]
  const tone = dueTone(task.due, done)
  const submissions = task.submissions ?? []
  const comments = task.comments ?? []
  const revisions = task.revisions?.length ? task.revisions : revision ? [revision] : []
  // Work can only be attached and sent for approval once the task is In progress.
  const canSubmit = canSubmitWork(isLeader, task.assignees, currentUser?.id, task.status)
  // Only the project leader can edit a task; regular members get a read-only detail view.
  const canEdit = Boolean(currentUser && isLeader)
  const canDelete = canDeleteTask(isLeader, task.assignees, currentUser?.id)

  async function handleWorkFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploadError('')
    setUploading(true)
    try {
      const result = await submitWork(roomId, task.id, file)
      if (!result.ok) setUploadError(result.error ?? 'Could not attach that file.')
    } finally {
      setUploading(false)
    }
  }

  async function handleRevisionSubmit(event: FormEvent) {
    event.preventDefault()
    setRevisionError('')
    const result = await requestRevision(roomId, task.id, revisionNote)
    if (!result.ok) {
      setRevisionError(result.error ?? 'Could not request a revision.')
      return
    }
    setRevisionNote('')
    setRevisionOpen(false)
  }

  async function handleRemoveSubmission(submissionId: string) {
    setUploadError('')
    setRemovingFileId(submissionId)
    const result = await deleteSubmission(task.id, submissionId)
    setRemovingFileId(null)
    setConfirmingFileId(null)
    if (!result.ok) setUploadError(result.error ?? 'Could not remove the file.')
  }

  async function handleCommentSubmit(event: FormEvent) {
    event.preventDefault()
    if (!commentBody.trim() || posting) return
    setCommentError('')
    setPosting(true)
    const result = await addComment(task.id, commentBody.trim())
    setPosting(false)
    if (!result.ok) {
      setCommentError(result.error ?? 'Could not post the comment.')
      return
    }
    setCommentBody('')
  }

  if (editOpen) {
    return (
      <EditTaskModal
        roomId={roomId}
        task={task}
        members={members}
        isOwner={isLeader}
        onClose={() => setEditOpen(false)}
      />
    )
  }

  if (revisionOpen) {
    return (
      <Modal
        title="Request revision"
        subtitle="Send this task back to In progress with clear notes for the assignee."
        width="md"
        onClose={() => setRevisionOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRevisionOpen(false)}
              className="secondary-btn"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="request-revision-form"
              disabled={!revisionNote.trim()}
              className="primary-btn"
            >
              <RotateCcw size={13} />
              Send revision
            </button>
          </>
        }
      >
        <form id="request-revision-form" className="space-y-4" onSubmit={handleRevisionSubmit}>
          <div className="border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[11px] font-bold text-slate-800">{task.title}</p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {assignees.length > 0
                ? `Assigned to ${assignees.map((member) => member.name).join(', ')}`
                : 'No assignee'}
            </p>
          </div>

          <label className="field-label">
            Leader revision note
            <textarea
              className="field min-h-[110px] resize-y"
              value={revisionNote}
              onChange={(event) => setRevisionNote(event.target.value)}
              placeholder="Explain what needs to be fixed before this can be approved…"
              maxLength={400}
              autoFocus
            />
          </label>

          {revisionError && (
            <p className="text-[10px] font-semibold text-rose-600">{revisionError}</p>
          )}

          <p className="border border-amber-100 bg-amber-50 px-3 py-2 text-[10px] leading-relaxed text-amber-700">
            The task will move back to In progress. Submitted files stay attached so the
            assignee can keep working.
          </p>
        </form>
      </Modal>
    )
  }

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
              onClick={async () => {
                await deleteTask(roomId, task.id)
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
              The task leaves the board immediately. You can undo this for 10 minutes before its
              description, attachment and submitted files are removed for good.
            </p>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title={task.title}
      subtitle={`${task.category} · ${STATUS_LABEL[task.status]} · Due ${formatLong(task.due)} · 23:59 WIB`}
      width="2xl"
      onClose={onClose}
      footer={
        <>
          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              title="Delete task"
              aria-label="Delete task"
              className="mr-auto grid size-8 place-items-center border border-rose-200 bg-white text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 size={14} />
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={() => setEditOpen(true)} className="secondary-btn">
              <Pencil size={13} />
              Edit task
            </button>
          )}
          {approval && isLeader && (
            <button
              type="button"
              onClick={() => {
                setRevisionNote('')
                setRevisionError('')
                setRevisionOpen(true)
              }}
              className="secondary-btn border-amber-200 text-amber-700 hover:bg-amber-50"
            >
              <RotateCcw size={13} />
              Request revision
            </button>
          )}
          {approval && isLeader && (
            <button
              type="button"
              onClick={() => moveTask(roomId, task.id, 1)}
              className="primary-btn"
            >
              <Check size={14} />
              Approve
            </button>
          )}
          {canSubmit && (
            <button
              type="button"
              onClick={() => submitForApproval(roomId, task.id)}
              disabled={submissions.length === 0}
              title={
                submissions.length === 0
                  ? 'Attach your completed work first'
                  : 'Send this task to Waiting for approval'
              }
              className="primary-btn"
            >
              <Send size={13} />
              Send for approval
            </button>
          )}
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
              : approval
                ? 'border-sky-300 bg-sky-50 text-sky-700'
                : inProgress
                  ? 'border-amber-300 bg-amber-50 text-amber-700'
                  : 'border-slate-200 bg-white text-slate-500'
          }`}
        >
          {done ? (
            <Check size={10} />
          ) : approval ? (
            <Clock size={10} />
          ) : inProgress ? (
            <RefreshCw size={10} />
          ) : (
            <span className="size-2 border border-slate-400" />
          )}
          {STATUS_LABEL[task.status]}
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

      {revisions.length > 0 && (
        <div className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
              Revision history
            </p>
            <span className="flex items-center gap-1 text-[9px] font-semibold text-slate-400">
              <History size={10} />
              {revisions.length} note{revisions.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="mt-2 space-y-2">
            {revisions.map((entry, index) => (
              <div
                key={`${entry.at}-${index}`}
                className="border border-amber-200 bg-amber-50 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bg-amber-200/70 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-[.08em] text-amber-800">
                    {index === 0 ? 'Latest' : `Round ${revisions.length - index}`}
                  </span>
                  <span className="text-[9px] font-semibold text-amber-700">
                    {memberById(members, entry.by)?.name ?? 'Project Leader'} ·{' '}
                    {new Date(entry.at).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-amber-900">
                  {entry.note}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {task.attachment && (
        <div className="mt-5">
          <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
            Attachment
          </p>
          {task.attachment.type.startsWith('image/') ? (
            <img
              src={task.attachment.url}
              alt={task.attachment.name}
              className="mt-2 max-h-[55vh] w-full border border-slate-200 bg-slate-50 object-contain"
            />
          ) : (
            <a
              href={task.attachment.url}
              target="_blank"
              rel="noreferrer"
              className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-teal-700 hover:underline"
            >
              <Paperclip size={12} />
              {task.attachment.name}
            </a>
          )}
          <p className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-400">
            <Paperclip size={10} />
            {task.attachment.name}
          </p>
        </div>
      )}

      {(canSubmit || submissions.length > 0) && (
        <div className="mt-5">
          <div className="flex items-center justify-between">
            <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
              {approval ? 'Submitted for approval' : 'Submission history'}
            </p>
            {submissions.length > 0 && (
              <span className="text-[9px] font-semibold text-emerald-600">
                {submissions.length} file{submissions.length > 1 ? 's' : ''}
              </span>
            )}
          </div>

          <div className="mt-2 space-y-2">
            {submissions.map((submission, index) => {
              const member = memberById(members, submission.memberId)
              return (
                <div
                  key={submission.id}
                  className="border border-slate-200 bg-slate-50 p-3"
                >
                  {submission.type.startsWith('image/') && (
                    <img
                      src={submission.url}
                      alt={submission.name}
                      className="mb-3 max-h-64 w-full border border-slate-200 bg-white object-contain"
                    />
                  )}
                  <div className="flex items-center gap-2">
                    <span
                      title={`Version ${index + 1}`}
                      className="shrink-0 bg-teal-100 px-1.5 py-0.5 text-[8px] font-bold text-teal-700"
                    >
                      v{index + 1}
                    </span>
                    <Paperclip size={13} className="shrink-0 text-teal-600" />
                    {member && <Avatar member={member} size="sm" />}
                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-slate-600">
                      {submission.name}
                    </span>
                    <span className="text-[8px] font-bold uppercase text-teal-600">
                      {submission.type.split('/').pop() || 'file'}
                    </span>
                    <a
                      href={submission.url}
                      download={submission.name}
                      className="flex shrink-0 items-center gap-1 border border-teal-200 bg-white px-2 py-1 text-[9px] font-bold text-teal-700 transition hover:bg-teal-50"
                    >
                      <Download size={10} />
                      Download
                    </a>
                    {canDeleteSubmission(
                      isLeader,
                      submission.memberId,
                      currentUser?.id,
                      task.status,
                    ) &&
                      (confirmingFileId === submission.id ? (
                        <span className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleRemoveSubmission(submission.id)}
                            disabled={removingFileId === submission.id}
                            className="bg-rose-600 px-2 py-1 text-[9px] font-bold text-white transition hover:bg-rose-700"
                          >
                            {removingFileId === submission.id ? 'Removing…' : 'Remove'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingFileId(null)}
                            className="border border-slate-200 bg-white px-2 py-1 text-[9px] font-bold text-slate-500 transition hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingFileId(submission.id)}
                          aria-label={`Remove ${submission.name}`}
                          title="Remove this file before sending for approval"
                          className="grid size-6 shrink-0 place-items-center border border-rose-200 bg-white text-rose-600 transition hover:bg-rose-50"
                        >
                          <Trash2 size={11} />
                        </button>
                      ))}
                  </div>
                  <p className="mt-1.5 text-[9px] text-slate-400">
                    {member?.name ?? 'Member'} ·{' '}
                    {new Date(submission.at).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {Math.max(1, Math.round(submission.size / 1024))} KB
                  </p>
                </div>
              )
            })}

            {canSubmit && (
              <label className="flex cursor-pointer items-center justify-center gap-2 border border-dashed border-teal-300 bg-teal-50 px-4 py-4 text-xs font-bold text-teal-700 transition hover:bg-teal-100">
                <Paperclip size={15} />
                {uploading ? 'Attaching\u2026' : 'Attach your completed work'}
                <input
                  type="file"
                  accept="image/*,video/*,.pdf,.doc,.docx,.zip"
                  className="hidden"
                  onChange={handleWorkFile}
                  disabled={uploading}
                />
              </label>
            )}

            {canSubmit && (
              <p className="text-[10px] leading-relaxed text-slate-400">
                Files up to 8 MB are uploaded to the project server so every member can review
                them.
              </p>
            )}

            {uploadError && (
              <p className="text-[10px] font-semibold text-rose-600">{uploadError}</p>
            )}
          </div>
        </div>
      )}

      <div className="mt-5">
        <div className="flex items-center justify-between">
          <p className="text-[9px] font-bold uppercase tracking-[.12em] text-slate-400">
            Discussion
          </p>
          <span className="flex items-center gap-1 text-[9px] font-semibold text-slate-400">
            <MessageSquare size={10} />
            {comments.length}
          </span>
        </div>

        <div className="mt-2 space-y-2">
          {comments.map((comment) => {
            const author = memberById(members, comment.memberId)
            return (
              <div key={comment.id} className="border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-2">
                  {author && <Avatar member={author} size="sm" />}
                  <span className="text-[10px] font-bold text-slate-700">
                    {author?.name ?? 'Member'}
                  </span>
                  <span className="text-[9px] text-slate-400">
                    {new Date(comment.at).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {canDeleteComment(isLeader, comment.memberId, currentUser?.id) && (
                    <button
                      type="button"
                      onClick={() => deleteComment(comment.id)}
                      aria-label="Delete comment"
                      title="Delete comment"
                      className="ml-auto grid size-5 place-items-center text-slate-300 transition hover:text-rose-500"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words pl-8 text-[11px] leading-relaxed text-slate-600">
                  {comment.body}
                </p>
              </div>
            )
          })}
          {comments.length === 0 && (
            <p className="border border-dashed border-slate-200 px-3 py-2 text-[11px] text-slate-400">
              No comments yet. Discuss the work here before approving.
            </p>
          )}
        </div>

        <form className="mt-2 flex items-start gap-2" onSubmit={handleCommentSubmit}>
          <textarea
            className="field min-h-[60px] flex-1 resize-y"
            value={commentBody}
            onChange={(event) => setCommentBody(event.target.value)}
            placeholder="Ask a question or add context…"
            maxLength={600}
          />
          <button
            type="submit"
            disabled={posting || !commentBody.trim()}
            className="primary-btn shrink-0"
          >
            <Send size={13} />
            {posting ? 'Posting…' : 'Comment'}
          </button>
        </form>
        {commentError && (
          <p className="mt-1 text-[10px] font-semibold text-rose-600">{commentError}</p>
        )}
      </div>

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

export function EditTaskModal({
  roomId,
  task,
  members,
  isOwner,
  onClose,
}: {
  roomId: string
  task: Task
  members: Member[]
  isOwner: boolean
  onClose: () => void
}) {
  const { state, updateTask } = useStore()
  const room = state.rooms.find((item) => item.id === roomId)
  const [title, setTitle] = useState(task.title)
  const [description, setDescription] = useState(task.description ?? '')
  const [category, setCategory] = useState<Category>(task.category)
  const [priority, setPriority] = useState<Priority>(task.priority)
  const [due, setDue] = useState(task.due)
  const [points, setPoints] = useState(task.points)
  const [assignees, setAssignees] = useState<string[]>(task.assignees)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const candidates = (room?.memberIds ?? [])
    .map((id) => memberById(members, id))
    .filter((member): member is Member => Boolean(member))

  function toggleAssignee(id: string) {
    setAssignees((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    )
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || busy) return
    if (isOwner && assignees.length === 0) {
      setError('Pick at least one assignee.')
      return
    }
    setError('')
    setBusy(true)
    const patch = {
      title,
      description,
      category,
      priority,
      due,
      points,
      ...(isOwner ? { assignees } : {}),
    }
    const result = await updateTask(task.id, patch)
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'Could not update the task.')
      return
    }
    onClose()
  }

  return (
    <Modal
      title="Edit task"
      subtitle={
        isOwner
          ? 'As project leader you can change every field, including assignees.'
          : 'You can update the task details. Only the leader can change assignees.'
      }
      width="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Cancel
          </button>
          <button type="submit" form="edit-task-form" disabled={busy} className="primary-btn">
            <Check size={14} />
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <form id="edit-task-form" className="space-y-4" onSubmit={handleSubmit}>
        <label className="field-label">
          Task title
          <input
            className="field"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={90}
            autoFocus
          />
        </label>

        <label className="field-label">
          Description
          <textarea
            className="field min-h-[80px] resize-y"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={300}
            placeholder="Add context, links or acceptance notes (optional)"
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

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="field-label">
            Due date
            <input
              className="field"
              type="date"
              value={due}
              onChange={(event) => setDue(event.target.value)}
            />
          </label>
          <label className="field-label">
            Points (1–10)
            <input
              className="field"
              type="number"
              min={1}
              max={10}
              value={points}
              onChange={(event) =>
                setPoints(Math.min(10, Math.max(1, Number(event.target.value) || 1)))
              }
            />
          </label>
        </div>

        {isOwner && (
          <div>
            <span className="field-label">Assignees</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {candidates.map((member) => {
                const selected = assignees.includes(member.id)
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => toggleAssignee(member.id)}
                    className={`flex items-center gap-1.5 border px-2 py-1 text-[10px] font-semibold transition ${
                      selected
                        ? 'border-teal-300 bg-teal-50 text-teal-700'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    <Avatar member={member} size="sm" />
                    {member.name}
                  </button>
                )
              })}
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">
              Assignees can edit the task and attach their work.
            </p>
          </div>
        )}

        {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
      </form>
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
          <dd className="text-[11px] font-semibold text-slate-700">Project server</dd>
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
        Rooms, tasks and files are saved on the project server, so everyone in a room sees the
        same board. Password recovery uses a one-time code shown in the server console.
      </p>
    </Modal>
  )
}

