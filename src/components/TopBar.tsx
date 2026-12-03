import { Bell, ChevronLeft, Copy, LogOut, Plus, UserPlus } from 'lucide-react'
import type { Member, Room } from '../types'
import { AvatarStack } from './ui'

export function TopBar({
  page,
  room,
  members,
  onBack,
  onOpenCreate,
  onOpenJoin,
  onCopyCode,
  onOpenMembers,
  onOpenInbox,
  unreadCount,
  onSignOut,
}: {
  page: 'hub' | 'workspace' | 'activity' | 'tasks'
  room: Room | null
  members: Member[]
  onBack: () => void
  onOpenCreate: () => void
  onOpenJoin: () => void
  onCopyCode: () => void
  onOpenMembers: () => void
  onOpenInbox: () => void
  unreadCount: number
  onSignOut: () => void
}) {
  const roomMembers = room
    ? room.memberIds
        .map((id) => members.find((m) => m.id === id))
        .filter((m): m is Member => Boolean(m))
    : []

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur">
      {page === 'workspace' && room ? (
        <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Group Labs"
              className="grid size-7 shrink-0 place-items-center text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-slate-900">{room.title}</h1>
              <div className="mt-0.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCopyCode}
                  title="Copy room code"
                  className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400 transition hover:text-teal-700"
                >
                  {room.code}
                  <Copy size={9} />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenMembers}
              aria-label={`Members: ${roomMembers.length}`}
              className="flex items-center"
            >
              <AvatarStack members={roomMembers} max={4} size="md" />
            </button>
            {/* Always last so the bell stays pinned to the right edge. */}
            <InboxButton unreadCount={unreadCount} onOpen={onOpenInbox} />
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <h1 className="text-base font-extrabold tracking-tight text-slate-950">
            {page === 'hub' ? 'Group Labs' : page === 'tasks' ? 'My Tasks' : 'My Activity'}
          </h1>

          <div className="flex items-center gap-2">
            {page === 'hub' && (
              <>
                <button
                  type="button"
                  onClick={onOpenJoin}
                  aria-label="Join room"
                  className="secondary-btn"
                >
                  <UserPlus size={14} />
                  <span className="hidden sm:inline">Join room</span>
                </button>
                <button type="button" onClick={onOpenCreate} className="primary-btn">
                  <Plus size={14} />
                  Create room
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Log out"
              title="Log out"
              className="ghost-btn lg:hidden"
            >
              <LogOut size={15} />
            </button>
            {/* Always last so the bell stays pinned to the right edge. */}
            <InboxButton unreadCount={unreadCount} onOpen={onOpenInbox} />
          </div>
        </div>
      )}
    </header>
  )
}

function InboxButton({ unreadCount, onOpen }: { unreadCount: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
      title="Notifications"
      className="relative grid size-8 shrink-0 place-items-center border border-slate-200 bg-white text-slate-500 transition hover:border-teal-300 hover:text-teal-700"
    >
      <Bell size={15} />
      {unreadCount > 0 && (
        <span className="absolute -right-1.5 -top-1.5 grid min-w-[16px] place-items-center rounded-full bg-rose-500 px-1 text-[11px] font-bold leading-4 text-white">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  )
}
