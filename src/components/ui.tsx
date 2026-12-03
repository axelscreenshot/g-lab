import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Hash, X } from 'lucide-react'
import type { Member, Room } from '../types'

const AVATAR_SIZES = {
  xs: 'size-5 text-[10px]',
  sm: 'size-6 text-[11px]',
  md: 'size-7 text-xs',
  lg: 'size-9 text-[11px]',
  xl: 'size-11 text-xs',
  '2xl': 'size-20 text-lg',
} as const

export type AvatarSize = keyof typeof AVATAR_SIZES

const ROOM_ICON_SIZES = {
  sm: 'size-8',
  md: 'size-10',
  xl: 'size-20',
} as const

const ROOM_ICON_GLYPHS = { sm: 15, md: 18, xl: 28 } as const

export function RoomIcon({
  room,
  size = 'md',
}: {
  room: Room
  size?: keyof typeof ROOM_ICON_SIZES
}) {
  return (
    <div
      className={`profile-avatar grid shrink-0 place-items-center overflow-hidden bg-teal-50 text-teal-600 ${ROOM_ICON_SIZES[size]}`}
    >
      {room.icon ? (
        <img src={room.icon.url} alt={`${room.title} group icon`} className="size-full object-cover" />
      ) : (
        <Hash size={ROOM_ICON_GLYPHS[size]} />
      )}
    </div>
  )
}

export function Avatar({
  member,
  size = 'md',
  ring = false,
}: {
  member: Member
  size?: AvatarSize
  ring?: boolean
}) {
  return (
    <div
      title={member.name}
      className={`profile-avatar grid shrink-0 place-items-center overflow-hidden font-bold text-white ${member.color} ${
        AVATAR_SIZES[size]
      } ${ring ? 'ring-2 ring-white' : ''}`}
    >
      {member.avatarUrl ? (
        <img
          src={member.avatarUrl}
          alt={`${member.name}'s profile photo`}
          className="size-full object-cover"
        />
      ) : (
        member.initials
      )}
    </div>
  )
}

export function AvatarStack({
  members,
  max = 5,
  size = 'md',
}: {
  members: Member[]
  max?: number
  size?: AvatarSize
}) {
  const shown = members.slice(0, max)
  const extra = members.length - shown.length
  return (
    <div className="flex items-center">
      {shown.map((member, index) => (
        <div key={member.id} className={index > 0 ? '-ml-2' : ''}>
          <Avatar member={member} size={size} ring />
        </div>
      ))}
      {extra > 0 && (
        <div
          className={`-ml-2 grid shrink-0 place-items-center bg-white font-bold text-slate-500 ring-2 ring-white ${
            AVATAR_SIZES[size]
          }`}
        >
          +{extra}
        </div>
      )}
    </div>
  )
}

export function ProgressBar({
  value,
  className = '',
  barClassName = 'bg-teal-600',
  height = 'h-1.5',
}: {
  value: number
  className?: string
  barClassName?: string
  height?: string
}) {
  return (
    <div className={`w-full bg-slate-100 ${height} ${className}`}>
      <div
        className={`${height} transition-all duration-500 ${barClassName}`}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  )
}

const WIDTHS = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
  '2xl': 'max-w-3xl',
} as const

/** Nested dialogs keep only the topmost one handling Escape and Tab. */
const modalStack: HTMLElement[] = []

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 'lg',
  bodyClassName = 'px-5 py-5',
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: keyof typeof WIDTHS
  bodyClassName?: string
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  // Focus is trapped inside the dialog and returned to the trigger on close.
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return undefined
    const previous = document.activeElement as HTMLElement | null
    modalStack.push(panel)
    // Keep an explicit autoFocus target if the browser already moved focus.
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true })

    const items = () =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null,
      )

    const onKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== panel) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = items()
      if (focusable.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      const inside = panel.contains(active)
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const index = modalStack.indexOf(panel)
      if (index !== -1) modalStack.splice(index, 1)
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`animate-fade-in flex max-h-[92dvh] w-full flex-col border border-slate-200 bg-white shadow-2xl focus:outline-none sm:max-h-[86vh] ${WIDTHS[width]}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2
              id={titleId}
              className="text-base font-extrabold tracking-tight text-slate-950"
            >
              {title}
            </h2>
            {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="grid size-9 shrink-0 place-items-center text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>
        <div className={`scrollbar-thin flex-1 overflow-y-auto ${bodyClassName}`}>{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center">
      <div className="grid size-10 place-items-center bg-white text-slate-400 shadow-sm">{icon}</div>
      <p className="mt-3 text-sm font-bold text-slate-700">{title}</p>
      <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function AiPlaceholder({
  title,
  description,
  bullet,
}: {
  title: string
  description: string
  bullet?: string
}) {
  return (
    <div className="border border-dashed border-teal-300 bg-teal-50/50 p-5">
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold uppercase tracking-[.12em] text-teal-700 ring-1 ring-teal-200">
          Placeholder
        </span>
        <span className="text-xs font-bold uppercase tracking-[.12em] text-slate-400">
          AI integration pending
        </span>
      </div>
      <p className="mt-3 text-sm font-bold text-slate-800">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
      {bullet && (
        <p className="mt-3 border-t border-teal-200/70 pt-3 text-[11px] leading-relaxed text-slate-500">
          {bullet}
        </p>
      )}
    </div>
  )
}
