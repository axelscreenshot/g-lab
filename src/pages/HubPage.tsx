import { Calendar, Folder, Plus, Trash2, UserPlus, Users } from 'lucide-react'
import type { Member, Room } from '../types'
import { formatShort, formatToday } from '../lib/date'
import { progressTone, roomProgress } from '../lib/selectors'
import { EmptyState, ProgressBar } from '../components/ui'

export function HubPage({
  rooms,
  members,
  currentUser,
  onOpenRoom,
  onOpenCreate,
  onOpenJoin,
  onDeleteRoom,
}: {
  rooms: Room[]
  members: Member[]
  currentUser: Member
  onOpenRoom: (room: Room) => void
  onOpenCreate: () => void
  onOpenJoin: () => void
  onDeleteRoom: (room: Room) => void
}) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
      <h2 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
        {formatToday()}
      </h2>

      {rooms.length === 0 ? (
        <div className="mt-8 max-w-xl">
          <EmptyState
            icon={<Folder size={18} />}
            title="No project rooms yet"
            description="Create a room for your team, or join one with a code from your project leader."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={onOpenCreate} className="primary-btn">
                  <Plus size={14} /> Create room
                </button>
                <button type="button" onClick={onOpenJoin} className="secondary-btn">
                  <UserPlus size={14} /> Join room
                </button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => {
            const progress = roomProgress(room)
            const tone = progressTone(progress.pct)
            const leader = room.ownerId === currentUser.id
            return (
              <article
                key={room.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpenRoom(room)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onOpenRoom(room)
                  }
                }}
                className="panel group cursor-pointer p-5 text-left transition hover:border-teal-300 hover:shadow-md"
              >
                <div className="flex items-start justify-between">
                  <div className={`grid size-11 place-items-center ${tone.icon}`}>
                    <Folder size={20} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-1 text-[11px] font-bold tracking-[.04em] ${
                        leader
                          ? 'bg-teal-50 text-teal-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {leader ? 'Leader' : 'Member'}
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onDeleteRoom(room)
                      }}
                      aria-label={`${leader ? 'Delete' : 'Leave'} ${room.title}`}
                      title={leader ? 'Delete room' : 'Leave room'}
                      className="grid size-7 place-items-center border border-slate-200 text-slate-300 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <h3 className="mt-4 text-[15px] font-extrabold leading-snug tracking-tight text-slate-900 group-hover:text-teal-800">
                  {room.title}
                </h3>
                <p className="mt-2 line-clamp-2 min-h-[32px] text-xs leading-relaxed text-slate-400">
                  {room.description}
                </p>

                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Progress</span>
                    <span className="font-bold tabular-nums text-slate-700">
                      {progress.pct}%
                    </span>
                  </div>
                  <ProgressBar
                    value={progress.pct}
                    className="mt-1.5"
                    barClassName={tone.bar}
                  />
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Users size={12} />
                    {room.memberIds.length} members
                  </span>
                  <span className={`flex items-center gap-1.5 font-semibold ${tone.text}`}>
                    <Calendar size={12} />
                    {formatShort(room.deadline)}
                  </span>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <p className="mt-6 text-xs text-slate-400">
        {rooms.length} active room{rooms.length === 1 ? '' : 's'} · {members.length} people in the
        G-Lab directory
      </p>
    </div>
  )
}
