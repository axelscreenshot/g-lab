import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { useStore } from './lib/store'
import { copyText } from './lib/clipboard'
import type { Room } from './types'
import { Sidebar, MobileNav, type Page } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { AuthPage } from './pages/AuthPage'
import { HubPage } from './pages/HubPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { ActivityPage } from './pages/ActivityPage'
import {
  AddTaskModal,
  AiSplitModal,
  CreateRoomModal,
  JoinRoomModal,
  MembersModal,
  RecapModal,
  SettingsModal,
  TasksModal,
} from './modals'

type ModalName =
  | 'create'
  | 'join'
  | 'addTask'
  | 'ai'
  | 'recap'
  | 'members'
  | 'tasks'
  | 'settings'

export default function App() {
  const { state, currentUser, toast, signOut, notify, removeRoom } = useStore()
  const [page, setPage] = useState<Page>('hub')
  const [currentRoomId, setCurrentRoomId] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalName | null>(null)

  const rooms = currentUser
    ? state.rooms.filter((room) => room.memberIds.includes(currentUser.id))
    : []
  const room = rooms.find((item) => item.id === currentRoomId) ?? null

  useEffect(() => {
    if (!currentUser) {
      setPage('hub')
      setCurrentRoomId(null)
      setModal(null)
    }
  }, [currentUser])

  useEffect(() => {
    if (page === 'workspace' && !room) setPage('hub')
  }, [page, room])

  if (!currentUser) {
    return (
      <>
        <AuthPage />
        {toast && <Toast message={toast} />}
      </>
    )
  }

  function openRoom(target: Room) {
    setCurrentRoomId(target.id)
    setPage('workspace')
    if (modal) setModal(null)
    window.scrollTo({ top: 0 })
  }

  function navigate(next: Page) {
    if (next === 'workspace' && !room) {
      setPage('hub')
      notify('Open a room from Group Labs first')
      return
    }
    setPage(next)
    window.scrollTo({ top: 0 })
  }

  async function copyRoomCode() {
    if (!room) return
    const ok = await copyText(room.code)
    notify(ok ? `Room code ${room.code} copied!` : 'Could not copy the room code.')
  }

  function handleDelete(target: Room) {
    removeRoom(target.id)
    if (currentRoomId === target.id) {
      setCurrentRoomId(null)
      setPage('hub')
    }
  }

  return (
    <>
      <div className="min-h-screen bg-[#f6f8fa]">
        <Sidebar
          page={page}
          rooms={rooms}
          members={state.members}
          currentUser={currentUser}
          currentRoomId={currentRoomId}
          onNavigate={navigate}
          onOpenRoom={openRoom}
          onOpenSettings={() => setModal('settings')}
          onSignOut={signOut}
        />

        <div className="lg:pl-56">
          <TopBar
            page={page}
            room={room}
            members={state.members}
            onBack={() => setPage('hub')}
            onOpenCreate={() => setModal('create')}
            onOpenJoin={() => setModal('join')}
            onCopyCode={copyRoomCode}
            onOpenMembers={() => setModal('members')}
            onSignOut={signOut}
          />

          <main className="pb-24 lg:pb-8">
            {page === 'hub' && (
              <HubPage
                rooms={rooms}
                members={state.members}
                currentUser={currentUser}
                onOpenRoom={openRoom}
                onOpenCreate={() => setModal('create')}
                onOpenJoin={() => setModal('join')}
                onDeleteRoom={handleDelete}
              />
            )}

            {page === 'workspace' && room && (
              <WorkspacePage
                room={room}
                onAddTask={() => setModal('addTask')}
                onAiSplit={() => setModal('ai')}
                onRecap={() => setModal('recap')}
                onMembers={() => setModal('members')}
                onTasks={() => setModal('tasks')}
              />
            )}

            {page === 'activity' && (
              <ActivityPage state={state} currentUser={currentUser} onOpenRoom={openRoom} />
            )}
          </main>
        </div>

        <MobileNav
          page={page}
          currentUser={currentUser}
          onNavigate={navigate}
          onOpenSettings={() => setModal('settings')}
        />
      </div>

      {modal === 'create' && (
        <CreateRoomModal
          existingCodes={state.rooms.map((item) => item.code)}
          onClose={() => setModal(null)}
          onCreated={(roomId) => {
            setModal(null)
            setCurrentRoomId(roomId)
            setPage('workspace')
            window.scrollTo({ top: 0 })
          }}
        />
      )}

      {modal === 'join' && (
        <JoinRoomModal
          onClose={() => setModal(null)}
          onJoined={(roomId) => {
            setModal(null)
            setCurrentRoomId(roomId)
            setPage('workspace')
            window.scrollTo({ top: 0 })
          }}
        />
      )}

      {modal === 'addTask' && room && (
        <AddTaskModal room={room} onClose={() => setModal(null)} />
      )}

      {modal === 'ai' && room && <AiSplitModal room={room} onClose={() => setModal(null)} />}

      {modal === 'recap' && room && <RecapModal room={room} onClose={() => setModal(null)} />}

      {modal === 'members' && room && (
        <MembersModal room={room} onClose={() => setModal(null)} />
      )}

      {modal === 'tasks' && room && <TasksModal room={room} onClose={() => setModal(null)} />}

      {modal === 'settings' && <SettingsModal onClose={() => setModal(null)} />}

      {toast && <Toast message={toast} />}
    </>
  )
}

function Toast({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="toast fixed bottom-20 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap border border-teal-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-xl lg:bottom-6"
    >
      <span className="grid size-4 place-items-center rounded-full bg-emerald-500 text-white">
        <Check size={10} />
      </span>
      {message}
    </div>
  )
}
