import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  BarChart3,
  ChevronDown,
  Folder,
  LayoutGrid,
  ListChecks,
  LogOut,
  Settings,
} from 'lucide-react'
import type { Member, Room } from '../types'
import { progressTone, roomProgress } from '../lib/selectors'
import { Avatar } from './ui'

export type Page = 'hub' | 'workspace' | 'activity' | 'tasks'

export function Sidebar({
  page,
  rooms,
  currentUser,
  currentRoomId,
  onNavigate,
  onOpenRoom,
  onOpenSettings,
  onSignOut,
}: {
  page: Page
  rooms: Room[]
  currentUser: Member
  currentRoomId: string | null
  onNavigate: (page: Page) => void
  onOpenRoom: (room: Room) => void
  onOpenSettings: () => void
  onSignOut: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const navRef = useRef<HTMLElement>(null)
  const hubRef = useRef<HTMLButtonElement>(null)
  const projectRef = useRef<HTMLButtonElement>(null)
  const activityRef = useRef<HTMLButtonElement>(null)
  const tasksRef = useRef<HTMLButtonElement>(null)
  const [indicator, setIndicator] = useState({ top: 0, height: 0 })

  const updateIndicator = useCallback(() => {
    const el =
      page === 'hub'
        ? hubRef.current
        : page === 'workspace'
          ? projectRef.current
          : page === 'activity'
            ? activityRef.current
            : tasksRef.current
    if (!el) return
    setIndicator({ top: el.offsetTop, height: el.offsetHeight })
  }, [page])

  // Measure after paint so the highlight always has a real position. Keeping
  // opacity out of the transition prevents a one-frame flash when the target
  // moves across the room list.
  useLayoutEffect(() => {
    updateIndicator()
    const timers = [40, 120, 260, 380].map((delay) => window.setTimeout(updateIndicator, delay))
    window.addEventListener('resize', updateIndicator)
    return () => {
      timers.forEach(clearTimeout)
      window.removeEventListener('resize', updateIndicator)
    }
  }, [updateIndicator, expanded, rooms.length])

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-56 flex-col border-r border-slate-200 bg-white/70 backdrop-blur lg:flex">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <img src="/glab-logo.png" alt="G-Lab" className="size-9 object-contain" />
        <div>
          <div className="text-[15px] font-extrabold tracking-tight text-slate-900">G-Lab</div>
          <div className="text-[11px] font-semibold uppercase tracking-[.17em] text-slate-400">
            Smart workspace
          </div>
        </div>
      </div>

      <nav ref={navRef} className="relative mt-3 flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        <span
          aria-hidden="true"
          className="nav-indicator pointer-events-none absolute left-3 right-3 z-0 transition-[top,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ top: indicator.top, height: indicator.height }}
        />
        <button
          ref={hubRef}
          type="button"
          onClick={() => onNavigate('hub')}
          className={`nav-item relative z-10 ${page === 'hub' ? 'active' : ''}`}
        >
          <LayoutGrid size={16} />
          Group Labs
        </button>

        <div>
          <button
            ref={projectRef}
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className={`nav-item relative z-10 ${page === 'workspace' ? 'active' : ''}`}
          >
            <Folder size={16} />
            <span className="flex-1">Current Project</span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                expanded ? 'rotate-0' : '-rotate-90'
              }`}
            />
          </button>

          <div
            className={`grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <div key={expanded ? 'open' : 'closed'} className="space-y-0.5">
                {rooms.map((room, index) => {
                  const tone = progressTone(roomProgress(room).pct)
                  const active = page === 'workspace' && room.id === currentRoomId
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => onOpenRoom(room)}
                      style={expanded ? { animationDelay: `${40 + index * 45}ms` } : undefined}
                      className={`flex w-full items-center gap-2.5 py-2 pl-8 pr-3 text-left text-[11px] transition ${
                        expanded ? 'room-item ' : ''
                      }${
                        active
                          ? 'bg-teal-50 font-semibold text-teal-700 shadow-[inset_2px_0_0_0_#0d9488]'
                          : 'font-medium text-slate-500 hover:bg-white/70 hover:text-slate-800'
                      }`}
                    >
                      <span className={`size-1.5 shrink-0 ${tone.dot}`} />
                      <span className="truncate">{room.title}</span>
                    </button>
                  )
                })}
                {rooms.length === 0 && (
                  <p className="px-2 py-2 text-xs text-slate-400">No rooms yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>

        <button
          ref={activityRef}
          type="button"
          onClick={() => onNavigate('activity')}
          className={`nav-item relative z-10 ${page === 'activity' ? 'active' : ''}`}
        >
          <BarChart3 size={16} />
          My activity
        </button>

        <button
          ref={tasksRef}
          type="button"
          onClick={() => onNavigate('tasks')}
          className={`nav-item relative z-10 ${page === 'tasks' ? 'active' : ''}`}
        >
          <ListChecks size={16} />
          My tasks
        </button>
      </nav>

      <div className="px-3 pb-3">
        <button type="button" onClick={onOpenSettings} className="nav-item">
          <Settings size={16} />
          Settings
        </button>
      </div>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center gap-2.5 border border-slate-200 bg-white p-2.5 shadow-sm">
          <Avatar member={currentUser} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold text-slate-800">{currentUser.name}</p>
            <p className="truncate text-[10px] font-semibold text-slate-400">
              @{currentUser.username ?? currentUser.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Log out"
            title="Log out"
            className="grid size-7 shrink-0 place-items-center text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </aside>
  )
}

export function MobileNav({
  page,
  currentUser,
  onNavigate,
  onOpenSettings,
}: {
  page: Page
  currentUser: Member
  onNavigate: (page: Page) => void
  onOpenSettings: () => void
}) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur lg:hidden">
      <button
        type="button"
        onClick={() => onNavigate('hub')}
        className={`mobile-nav ${page === 'hub' ? 'text-teal-600' : ''}`}
      >
        <LayoutGrid size={18} />
        Hub
      </button>
      <button
        type="button"
        onClick={() => onNavigate('workspace')}
        className={`mobile-nav ${page === 'workspace' ? 'text-teal-600' : ''}`}
      >
        <Folder size={18} />
        Project
      </button>
      <button
        type="button"
        onClick={() => onNavigate('activity')}
        className={`mobile-nav ${page === 'activity' ? 'text-teal-600' : ''}`}
      >
        <BarChart3 size={18} />
        Activity
      </button>
      <button
        type="button"
        onClick={() => onNavigate('tasks')}
        className={`mobile-nav ${page === 'tasks' ? 'text-teal-600' : ''}`}
      >
        <ListChecks size={18} />
        Tasks
      </button>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label="Open settings"
        className="ml-1 -mt-6"
      >
        <Avatar member={currentUser} size="xl" ring />
      </button>
    </nav>
  )
}
