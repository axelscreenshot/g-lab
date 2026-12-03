import { useEffect, useState } from 'react'
import { Check, Trash2, Undo2 } from 'lucide-react'
import { useStore } from './lib/store'
import { copyText } from './lib/clipboard'
import type { Room } from './types'
import { Sidebar, MobileNav, type Page } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { AuthPage } from './pages/AuthPage'
import { HubPage } from './pages/HubPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { ActivityPage } from './pages/ActivityPage'
import { MyTasksPage } from './pages/MyTasksPage'
import { ConfirmDialog, NotificationsModal } from './notifications'
import { ChatDock } from './components/ChatDock'
import {
  AddTaskModal,
  AiSplitModal,
  CreateRoomModal,
  DataModal,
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
  | 'inbox'
  | 'data'

export default function App() {
  const { state, currentUser, toast, signOut, notify, removeRoom, undo, undoDelete } = useStore()
  const [page, setPage] = useState<Page>('hub')
  const [currentRoomId, setCurrentRoomId] = useState<string | null>(null)
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null)
  const [confirmRoom, setConfirmRoom] = useState<Room | null>(null)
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

  function openRoom(target: Room, taskId: string | null = null) {
    setCurrentRoomId(target.id)
    setFocusTaskId(taskId)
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
    void removeRoom(target.id)
    if (currentRoomId === target.id) {
      setCurrentRoomId(null)
      setPage('hub')
    }
  }

  const unreadCount = state.notifications.filter((item) => item.reminder || !item.read).length

  function openNotification(roomId: string, taskId: string | null) {
    const target = rooms.find((item) => item.id === roomId)
    if (!target) {
      notify('That room is no longer available.')
      return
    }
    openRoom(target, taskId)
  }

  return (
    <>
      <div className="min-h-screen bg-[#f6f8fa]">
        <Sidebar
          page={page}
          rooms={rooms}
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
            onOpenInbox={() => setModal('inbox')}
            unreadCount={unreadCount}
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
                onDeleteRoom={(target) => setConfirmRoom(target)}
              />
            )}

            {page === 'workspace' && room && (
              <WorkspacePage
                room={room}
                focusTaskId={focusTaskId}
                onAddTask={() => setModal('addTask')}
                onAiSplit={() => setModal('ai')}
                onRecap={() => setModal('recap')}
                onTasks={() => setModal('tasks')}
                onData={() => setModal('data')}
              />
            )}

            {page === 'activity' && (
              <ActivityPage state={state} currentUser={currentUser} onOpenRoom={openRoom} />
            )}

            {page === 'tasks' && (
              <MyTasksPage state={state} currentUser={currentUser} onOpenRoom={openRoom} />
            )}
          </main>
        </div>

        <MobileNav
          page={page}
          currentUser={currentUser}
          onNavigate={navigate}
          onOpenSettings={() => setModal('settings')}
        />

        {modal !== 'settings' && <ChatDock rooms={rooms} />}
      </div>

      {modal === 'create' && (
        <CreateRoomModal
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
        <AddTaskModal
          room={room}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'ai' && room && <AiSplitModal room={room} onClose={() => setModal(null)} />}

      {modal === 'recap' && room && <RecapModal room={room} onClose={() => setModal(null)} />}

      {modal === 'members' && room && (
        <MembersModal room={room} onClose={() => setModal(null)} />
      )}

      {modal === 'tasks' && room && <TasksModal room={room} onClose={() => setModal(null)} />}

      {modal === 'settings' && <SettingsModal onClose={() => setModal(null)} />}

      {modal === 'data' && room && (
        <DataModal
          room={room}
          isLeader={room.ownerId === currentUser.id}
          onClose={() => setModal(null)}
        />
      )}

      {modal === 'inbox' && (
        <NotificationsModal
          onClose={() => setModal(null)}
          onOpen={(roomId, taskId) => openNotification(roomId, taskId)}
        />
      )}

      {confirmRoom && (
        <ConfirmDialog
          title={
            confirmRoom.ownerId === currentUser.id
              ? 'Delete this project room?'
              : 'Leave this project room?'
          }
          subtitle={confirmRoom.title}
          confirmLabel={confirmRoom.ownerId === currentUser.id ? 'Delete room' : 'Leave room'}
          onConfirm={() => handleDelete(confirmRoom)}
          onClose={() => setConfirmRoom(null)}
        >
          {confirmRoom.ownerId === currentUser.id ? (
            <p>
              Every task, submission and comment in <strong>{confirmRoom.title}</strong> will be
              removed for all members. This cannot be undone.
            </p>
          ) : (
            <p>
              You will lose access to <strong>{confirmRoom.title}</strong> and its board. Ask your
              project leader for the room code if you need to join again.
            </p>
          )}
        </ConfirmDialog>
      )}

      {undo && !modal && !confirmRoom && (
        <div className="fixed bottom-32 left-1/2 z-[45] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap border border-slate-800 bg-slate-900 px-4 py-2.5 text-[11px] font-semibold text-white shadow-2xl lg:bottom-16">
          <Trash2 size={13} />
          <span className="max-w-[42vw] truncate">{undo.label} deleted</span>
          <button
            type="button"
            onClick={() => void undoDelete()}
            className="flex items-center gap-1 bg-white/15 px-2 py-1 text-xs font-bold text-white transition hover:bg-white/25"
          >
            <Undo2 size={11} />
            Undo
          </button>
        </div>
      )}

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
