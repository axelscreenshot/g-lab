import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Film,
  ImagePlus,
  MessageCircle,
  Send,
  X,
} from 'lucide-react'
import type { ChatMessage, Member, Room, TaskAttachment } from '../types'
import { useStore } from '../lib/store'
import { api } from '../lib/api'
import { formatClock } from '../lib/date'
import { Avatar, RoomIcon } from './ui'
import { MemberProfileModal } from './ProfileModal'
import { RoomInfoModal } from './RoomInfoModal'

type ChatTarget = { kind: 'room'; id: string } | { kind: 'member'; id: string }

const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024

function attachmentLabel(attachment: TaskAttachment): string {
  return attachment.type.startsWith('video/') ? 'Video' : 'Photo'
}

function messagePreview(message: ChatMessage | undefined): string {
  if (!message) return 'No messages yet'
  if (message.body) return message.body
  if (message.attachment) return attachmentLabel(message.attachment)
  return 'No messages yet'
}

function lastMessage(messages: ChatMessage[]): ChatMessage | undefined {
  return messages[messages.length - 1]
}

export function ChatDock({ rooms }: { rooms: Room[] }) {
  const { currentUser, state, onlineIds, sendChatMessage, sendDirectMessage } = useStore()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<ChatTarget | null>(null)
  const [body, setBody] = useState('')
  const [attachment, setAttachment] = useState<TaskAttachment | null>(null)
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [roomInfoOpen, setRoomInfoOpen] = useState(false)
  const [profileMember, setProfileMember] = useState<Member | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const directMessages = state.directMessages ?? []
  const room = target?.kind === 'room' ? rooms.find((item) => item.id === target.id) ?? null : null
  const directMember =
    target?.kind === 'member'
      ? state.members.find((member) => member.id === target.id) ?? null
      : null
  const title = room?.title ?? directMember?.name ?? ''
  const messages = room
    ? room.messages ?? []
    : directMember
      ? directMessages.filter(
          (message) =>
            (message.memberId === currentUser?.id && message.recipientId === directMember.id) ||
            (message.memberId === directMember.id && message.recipientId === currentUser?.id),
        )
      : []

  useEffect(() => {
    if (!open) return
    const element = listRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [open, target, messages.length])

  useEffect(() => {
    if (!target) return
    const exists =
      target.kind === 'room'
        ? rooms.some((item) => item.id === target.id)
        : state.members.some((member) => member.id === target.id)
    if (!exists) setTarget(null)
  }, [rooms, state.members, target])

  if (!currentUser) return null
  const userId = currentUser.id

  const contacts = state.members.filter((member) => member.id !== userId)
  const conversations = contacts
    .map((member) => ({
      member,
      messages: directMessages.filter(
        (message) =>
          (message.memberId === currentUser.id && message.recipientId === member.id) ||
          (message.memberId === member.id && message.recipientId === currentUser.id),
      ),
    }))
    .sort((a, b) => {
      const aLast = lastMessage(a.messages)?.at ?? ''
      const bLast = lastMessage(b.messages)?.at ?? ''
      return bLast.localeCompare(aLast) || a.member.name.localeCompare(b.member.name)
    })

  function closeChat() {
    setOpen(false)
    setTarget(null)
    setBody('')
    setAttachment(null)
    setError('')
  }

  function chooseTarget(next: ChatTarget) {
    setTarget(next)
    setBody('')
    setAttachment(null)
    setError('')
    setRoomInfoOpen(false)
    setProfileMember(null)
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!/^(image|video)\//.test(file.type)) {
      setError('Only images and videos can be sent in chat.')
      return
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError('That file is larger than 8 MB. Pick a smaller one.')
      return
    }
    setUploading(true)
    setError('')
    const result = await api.upload(file, userId)
    setUploading(false)
    if (!result.ok || !result.file) {
      setError(result.error ?? 'Could not upload that file.')
      return
    }
    setAttachment(result.file)
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (!target || sending) return
    const message = body.trim()
    if (!message && !attachment) return

    setSending(true)
    setError('')
    const result =
      target.kind === 'room'
        ? await sendChatMessage(target.id, message, attachment?.id)
        : await sendDirectMessage(target.id, message, attachment?.id)
    setSending(false)

    if (!result.ok) {
      setError(result.error ?? 'Could not send the message.')
      return
    }
    setBody('')
    setAttachment(null)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      event.currentTarget.form?.requestSubmit()
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (open) closeChat()
          else setOpen(true)
        }}
        aria-label={open ? 'Close chat' : 'Open chat'}
        aria-expanded={open}
        aria-controls="team-chat-panel"
        className="chat-fab fixed bottom-[calc(4.75rem + env(safe-area-inset-bottom))] right-4 z-[46] grid size-12 place-items-center bg-teal-600 text-white shadow-lg shadow-teal-900/20 transition hover:bg-teal-700 lg:bottom-6"
      >
        {open ? <X size={19} /> : <MessageCircle size={20} />}
      </button>

      {open && (
        <section
          id="team-chat-panel"
          aria-label="Chat"
          className="fixed bottom-[calc(8.5rem + env(safe-area-inset-bottom))] right-4 z-[46] flex h-[min(72vh,560px)] w-[calc(100vw-2rem)] max-w-sm flex-col overflow-hidden border border-slate-200 bg-white shadow-2xl lg:bottom-24"
        >
          <header className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5">
            {target ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTarget(null)
                    setBody('')
                    setAttachment(null)
                    setError('')
                  }}
                  aria-label="Back to chats"
                  className="grid size-8 shrink-0 place-items-center text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  <ArrowLeft size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (room) setRoomInfoOpen(true)
                    else if (directMember) setProfileMember(directMember)
                  }}
                  title={room ? 'Open group details' : 'View member profile'}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left transition hover:opacity-75"
                >
                  {room ? (
                    <RoomIcon room={room} size="md" />
                  ) : (
                    directMember && <Avatar member={directMember} size="lg" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900">{title}</p>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">
                      {room
                        ? `${onlineIds.filter((id) => room.memberIds.includes(id)).length} online · ${room.memberIds.length} members`
                        : directMember && onlineIds.includes(directMember.id)
                          ? 'Active now'
                          : 'Offline'}
                    </p>
                  </div>
                </button>
              </>
            ) : (
              <>
                <div className="grid size-8 shrink-0 place-items-center bg-teal-50 text-teal-600">
                  <MessageCircle size={17} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900">Chats</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">
                    Choose a group or teammate
                  </p>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={closeChat}
              aria-label="Close chat"
              className="grid size-8 shrink-0 place-items-center text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X size={16} />
            </button>
          </header>

          {!target ? (
            <div className="flex-1 overflow-y-auto bg-slate-50">
              <p className="px-3.5 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Groups
              </p>
              {rooms.length === 0 && (
                <p className="px-3.5 py-3 text-[11px] text-slate-400">
                  Join a project room to start a group chat.
                </p>
              )}
              {rooms.map((item) => {
                const preview = messagePreview(lastMessage(item.messages ?? []))
                const time = lastMessage(item.messages ?? [])?.at
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => chooseTarget({ kind: 'room', id: item.id })}
                    className="flex w-full items-center gap-2.5 border-b border-slate-200/70 bg-white px-3.5 py-2.5 text-left transition hover:bg-teal-50/60"
                  >
                    <RoomIcon room={item} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-800">{item.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">{preview}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {time && <span className="text-[10px] text-slate-400">{formatClock(new Date(time))}</span>}
                      <ChevronRight size={13} className="text-slate-300" />
                    </div>
                  </button>
                )
              })}

              <p className="px-3.5 pb-1 pt-4 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                Direct messages
              </p>
              {conversations.map(({ member, messages: thread }) => {
                const last = lastMessage(thread)
                const online = onlineIds.includes(member.id)
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => chooseTarget({ kind: 'member', id: member.id })}
                    className="flex w-full items-center gap-2.5 border-b border-slate-200/70 bg-white px-3.5 py-2.5 text-left transition hover:bg-teal-50/60"
                  >
                    <div className="relative shrink-0">
                      <Avatar member={member} size="xl" />
                      {online && (
                        <span className="chat-status-dot absolute -bottom-0.5 -right-0.5 size-2.5 border-2 border-white bg-emerald-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-800">{member.name}</p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {messagePreview(last)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {last && <span className="text-[10px] text-slate-400">{formatClock(new Date(last.at))}</span>}
                      <ChevronRight size={13} className="text-slate-300" />
                    </div>
                  </button>
                )
              })}
            </div>
          ) : (
            <>
              <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3 py-3">
                {messages.length === 0 && (
                  <div className="border border-dashed border-slate-300 bg-white px-3 py-6 text-center">
                    <p className="text-[11px] font-semibold text-slate-500">No messages yet.</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {room ? 'Say hi to your team.' : `Start a conversation with ${title}.`}
                    </p>
                  </div>
                )}
                {messages.map((message) => {
                  const author = state.members.find((member) => member.id === message.memberId)
                  const own = message.memberId === currentUser.id
                  return (
                    <div
                      key={message.id}
                      className={`flex items-start gap-2 ${own ? 'flex-row-reverse' : ''}`}
                    >
                      {author && <Avatar member={author} size="sm" />}
                      <div className={`min-w-0 max-w-[82%] ${own ? 'text-right' : ''}`}>
                        <p className="mb-0.5 text-[10px] font-semibold text-slate-400">
                          {own ? 'You' : author?.name ?? 'Member'} · {formatClock(new Date(message.at))}
                        </p>
                        <div
                          className={`overflow-hidden text-left ${
                            own
                              ? 'bg-teal-600 text-white'
                              : 'border border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          {message.attachment && (
                            <ChatAttachmentView attachment={message.attachment} own={own} />
                          )}
                          {message.body && (
                            <p className="whitespace-pre-wrap break-words px-2.5 py-2 text-[11px] leading-relaxed">
                              {message.body}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              <form onSubmit={send} className="border-t border-slate-200 p-2.5">
                {attachment && (
                  <div className="mb-2 flex items-center gap-2 border border-slate-200 bg-slate-50 p-1.5">
                    {attachment.type.startsWith('image/') ? (
                      <img
                        src={attachment.url}
                        alt={attachment.name}
                        className="size-10 object-cover"
                      />
                    ) : (
                      <div className="grid size-10 place-items-center bg-slate-200 text-slate-500">
                        <Film size={16} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10px] font-semibold text-slate-600">
                        {attachment.name}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {attachmentLabel(attachment)} ready to send
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      aria-label="Remove attachment"
                      className="grid size-6 place-items-center text-slate-400 hover:text-rose-600"
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}
                <div className="flex items-end gap-1.5">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={chooseFile}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading || sending}
                    aria-label="Attach image or video"
                    className="grid size-9 shrink-0 place-items-center text-slate-400 transition hover:bg-slate-100 hover:text-teal-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {uploading ? <span className="text-[9px] font-bold">...</span> : <ImagePlus size={17} />}
                  </button>
                  <textarea
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={`Message ${title}…`}
                    maxLength={500}
                    rows={2}
                    className="field min-h-[42px] flex-1 resize-none py-2 text-[11px]"
                  />
                  <button
                    type="submit"
                    disabled={sending || uploading || (!body.trim() && !attachment)}
                    aria-label="Send message"
                    className="grid size-9 shrink-0 place-items-center bg-teal-600 text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                  >
                    <Send size={14} />
                  </button>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] text-slate-400">
                    Enter to send · Shift+Enter for a new line
                  </span>
                  <span className="text-[10px] text-slate-400">{body.length}/500</span>
                </div>
                {error && <p className="mt-1 text-[10px] font-semibold text-rose-600">{error}</p>}
              </form>
            </>
          )}
        </section>
      )}

      {roomInfoOpen && room && (
        <RoomInfoModal room={room} onClose={() => setRoomInfoOpen(false)} />
      )}
      {profileMember && (
        <MemberProfileModal member={profileMember} onClose={() => setProfileMember(null)} />
      )}
    </>
  )
}

function ChatAttachmentView({
  attachment,
  own,
}: {
  attachment: TaskAttachment
  own: boolean
}) {
  if (attachment.type.startsWith('image/')) {
    return (
      <a href={attachment.url} target="_blank" rel="noreferrer" className="block">
        <img
          src={attachment.url}
          alt={attachment.name}
          loading="lazy"
          className="max-h-56 w-full max-w-[240px] object-cover"
        />
      </a>
    )
  }
  if (attachment.type.startsWith('video/')) {
    return (
      <video
        src={attachment.url}
        controls
        preload="metadata"
        className="max-h-56 w-full max-w-[240px] bg-black"
      />
    )
  }
  return (
    <a
      href={attachment.url}
      target="_blank"
      rel="noreferrer"
      className={`block px-2.5 py-2 text-[11px] underline ${own ? 'text-white' : 'text-teal-700'}`}
    >
      {attachment.name}
    </a>
  )
}
