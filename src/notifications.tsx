import { AlertTriangle, Bell, BellRing, Check, MessageSquare, RotateCcw, Send, Clock } from 'lucide-react'
import type { Notification, NotificationKind } from './types'
import { useStore } from './lib/store'
import { Modal } from './components/ui'

const KIND_META: Record<
  NotificationKind,
  { icon: typeof Bell; tile: string; label: string }
> = {
  revision: { icon: RotateCcw, tile: 'bg-amber-50 text-amber-600', label: 'Revision' },
  approved: { icon: Check, tile: 'bg-emerald-50 text-emerald-600', label: 'Approved' },
  submitted: { icon: Send, tile: 'bg-sky-50 text-sky-600', label: 'Approval' },
  comment: { icon: MessageSquare, tile: 'bg-teal-50 text-teal-600', label: 'Comment' },
  'reminder-approval': { icon: Clock, tile: 'bg-sky-50 text-sky-600', label: 'Approval reminder' },
  'reminder-overdue': { icon: AlertTriangle, tile: 'bg-rose-50 text-rose-600', label: 'Overdue' },
}

function timeLabel(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function NotificationsModal({
  onClose,
  onOpen,
}: {
  onClose: () => void
  onOpen: (roomId: string, taskId: string | null) => void
}) {
  const { state, markAllRead, markRead } = useStore()
  const notifications = state.notifications
  const reminders = notifications.filter((item) => item.reminder)
  const events = notifications.filter((item) => !item.reminder)
  const unreadEvents = events.filter((item) => !item.read)

  function open(item: Notification) {
    if (!item.roomId) return
    if (!item.reminder && !item.read) void markRead([item.id])
    onOpen(item.roomId, item.taskId)
    onClose()
  }

  return (
    <Modal
      title="Notifications"
      subtitle={
        reminders.length + unreadEvents.length > 0
          ? `${reminders.length + unreadEvents.length} item${
              reminders.length + unreadEvents.length === 1 ? '' : 's'
            } ${reminders.length + unreadEvents.length === 1 ? 'needs' : 'need'} your attention`
          : 'You are all caught up.'
      }
      width="lg"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => void markAllRead()}
            disabled={unreadEvents.length === 0}
            className="secondary-btn"
          >
            <Check size={13} />
            Mark all as read
          </button>
          <button type="button" onClick={onClose} className="primary-btn">
            Close
          </button>
        </>
      }
    >
      {reminders.length > 0 && (
        <section>
          <p className="text-[11px] font-bold uppercase tracking-[.12em] text-slate-400">
            Needs attention
          </p>
          <div className="mt-2 space-y-2">
            {reminders.map((item) => (
              <NotificationRow key={item.id} item={item} onOpen={() => open(item)} />
            ))}
          </div>
        </section>
      )}

      <section className={reminders.length ? 'mt-5' : ''}>
        <p className="text-[11px] font-bold uppercase tracking-[.12em] text-slate-400">
          Activity
        </p>
        <div className="mt-2 space-y-2">
          {events.map((item) => (
            <NotificationRow key={item.id} item={item} onOpen={() => open(item)} />
          ))}
          {events.length === 0 && (
            <p className="border border-dashed border-slate-200 px-3 py-6 text-center text-[11px] text-slate-400">
              Revision requests, approvals and comments will show up here.
            </p>
          )}
        </div>
      </section>
    </Modal>
  )
}

function NotificationRow({ item, onOpen }: { item: Notification; onOpen: () => void }) {
  const meta = KIND_META[item.kind]
  const Icon = meta.icon
  const unread = item.reminder || !item.read

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-start gap-3 border p-3 text-left transition hover:border-teal-300 hover:bg-teal-50/40 ${
        unread ? 'border-slate-200 bg-white' : 'border-slate-100 bg-slate-50/60'
      }`}
    >
      <span className={`grid size-8 shrink-0 place-items-center ${meta.tile}`}>
        <Icon size={14} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[11px] font-bold text-slate-800">{item.title}</span>
          {unread && <span className="size-1.5 shrink-0 bg-teal-500" aria-label="Unread" />}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
          {item.body}
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.1em] text-slate-400">
          {meta.label}
          <span className="text-slate-300">·</span>
          {timeLabel(item.at)}
        </span>
      </span>
    </button>
  )
}

export function ConfirmDialog({
  title,
  subtitle,
  confirmLabel,
  onConfirm,
  onClose,
  children,
}: {
  title: string
  subtitle?: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      width="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm()
              onClose()
            }}
            className="flex items-center gap-1.5 bg-rose-600 px-3.5 py-2 text-[11px] font-bold text-white transition hover:bg-rose-700"
          >
            <AlertTriangle size={13} />
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3 border border-rose-200 bg-rose-50 px-3 py-3">
        <span className="grid size-7 shrink-0 place-items-center text-rose-600">
          <BellRing size={14} />
        </span>
        <div className="text-[11px] leading-relaxed text-rose-800">{children}</div>
      </div>
    </Modal>
  )
}
