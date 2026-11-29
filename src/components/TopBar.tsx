import { ChevronLeft, Copy, LogOut, Plus, UserPlus } from 'lucide-react'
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
  onSignOut,
}: {
  page: 'hub' | 'workspace' | 'activity'
  room: Room | null
  members: Member[]
  onBack: () => void
  onOpenCreate: () => void
  onOpenJoin: () => void
  onCopyCode: () => void
  onOpenMembers: () => void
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
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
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
                  className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[.12em] text-slate-400 transition hover:text-teal-700"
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
              aria-label={`Active members: ${roomMembers.length}`}
              className="flex items-center"
            >
              <AvatarStack members={roomMembers} max={4} size="md" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <h1 className="text-base font-extrabold tracking-tight text-slate-950">
            {page === 'hub' ? 'Group Labs' : 'My Activity'}
          </h1>

          <div className="flex items-center gap-2">
            {page === 'hub' && (
              <>
                <button type="button" onClick={onOpenJoin} className="secondary-btn">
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
          </div>
        </div>
      )}
    </header>
  )
}
