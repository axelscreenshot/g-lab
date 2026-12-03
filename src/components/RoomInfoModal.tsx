import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Camera, Save, Users } from 'lucide-react'
import type { Room } from '../types'
import { useStore } from '../lib/store'
import { AvatarStack, Modal, RoomIcon } from './ui'
import { ImageCropModal } from './ImageCropModal'

export function RoomInfoModal({ room, onClose }: { room: Room; onClose: () => void }) {
  const { state, onlineIds, updateRoomProfile } = useStore()
  const [title, setTitle] = useState(room.title)
  const [description, setDescription] = useState(room.description)
  const [iconFile, setIconFile] = useState<File | null>(null)
  const [iconPreview, setIconPreview] = useState(room.icon?.url ?? '')
  const [cropSrc, setCropSrc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isLeader = state.sessionUserId === room.ownerId
  const members = room.memberIds
    .map((id) => state.members.find((member) => member.id === id))
    .filter((member): member is NonNullable<typeof member> => Boolean(member))
  const onlineCount = members.filter((member) => onlineIds.includes(member.id)).length
  const previewRoom: Room = {
    ...room,
    title: title.trim() || room.title,
    icon: iconPreview
      ? {
          id: room.icon?.id ?? 'icon-preview',
          name: room.icon?.name ?? 'Group icon',
          type: room.icon?.type ?? 'image/jpeg',
          size: room.icon?.size ?? 0,
          url: iconPreview,
        }
      : room.icon,
  }

  function chooseIcon(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file for the group icon.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('That image is larger than 8 MB. Pick a smaller one.')
      return
    }
    setError('')
    if (cropSrc) URL.revokeObjectURL(cropSrc)
    setCropSrc(URL.createObjectURL(file))
  }

  function applyCrop(file: File) {
    if (iconPreview.startsWith('blob:')) URL.revokeObjectURL(iconPreview)
    setIconFile(file)
    setIconPreview(URL.createObjectURL(file))
    if (cropSrc) URL.revokeObjectURL(cropSrc)
    setCropSrc('')
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (!isLeader || busy) return
    if (title.trim().length < 2) {
      setError('Give the project a name first.')
      return
    }
    setError('')
    setBusy(true)
    const result = await updateRoomProfile(
      room.id,
      { title: title.trim(), description },
      iconFile,
    )
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'Could not update the group details.')
      return
    }
    onClose()
  }

  return (
    <>
      <Modal
        title="Group details"
        subtitle={isLeader ? 'You can edit this group as its leader.' : 'Group information for members.'}
        width="md"
        onClose={onClose}
        footer={
          <>
            <button type="button" onClick={onClose} className="secondary-btn">
              Close
            </button>
            {isLeader && (
              <button type="submit" form="group-info-form" disabled={busy} className="primary-btn">
                <Save size={13} />
                {busy ? 'Saving…' : 'Save details'}
              </button>
            )}
          </>
        }
      >
        <form id="group-info-form" onSubmit={handleSave}>
          <div className="flex flex-col items-center gap-4 border border-slate-200 bg-slate-50/70 px-5 py-6 sm:flex-row">
            <div className="shrink-0">
              {isLeader ? (
                <label
                  aria-label="Change group icon"
                  title="Change group icon"
                  className="group relative block cursor-pointer"
                >
                  <RoomIcon room={previewRoom} size="xl" />
                  <span
                    aria-hidden="true"
                    className="profile-avatar pointer-events-none absolute inset-0 grid place-items-center bg-black/55 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    <Camera size={20} />
                  </span>
                  <input type="file" accept="image/*" className="sr-only" onChange={chooseIcon} />
                </label>
              ) : (
                <RoomIcon room={previewRoom} size="xl" />
              )}
            </div>
            <div className="min-w-0 text-center sm:text-left">
              <h3 className="truncate text-base font-extrabold tracking-tight text-slate-950">
                {title.trim() || room.title}
              </h3>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-slate-400 sm:justify-start">
                <Users size={12} />
                {onlineCount} online · {members.length} member{members.length === 1 ? '' : 's'}
              </p>
              <div className="mt-3 flex justify-center sm:justify-start">
                <AvatarStack members={members} max={6} size="sm" />
              </div>
            </div>
          </div>

          <div className="mt-5">
            <label className="field-label" htmlFor="group-title">
              Project name
            </label>
            {isLeader ? (
              <input
                id="group-title"
                className="field"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={80}
                placeholder="e.g. Human Computer Interaction"
              />
            ) : (
              <p className="mt-1.5 border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
                {room.title}
              </p>
            )}
          </div>

          <div className="mt-4">
            <label className="field-label" htmlFor="group-description">
              Description
            </label>
            {isLeader ? (
              <textarea
                id="group-description"
                className="field min-h-[110px] resize-y"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={300}
                placeholder="What is this group working on?"
              />
            ) : (
              <p className="mt-1.5 min-h-[86px] whitespace-pre-wrap break-words border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                {description || 'No group description yet.'}
              </p>
            )}
            {isLeader && (
              <p className="mt-1 text-right text-[11px] text-slate-400">{description.length}/300</p>
            )}
          </div>

          {isLeader && (
            <p className="mt-3 border border-teal-100 bg-teal-50 px-3 py-2 text-[11px] leading-relaxed text-teal-700">
              The name, icon and description are visible to everyone in this group and on its
              project card.
            </p>
          )}
          {error && <p className="mt-3 text-xs font-semibold text-rose-600">{error}</p>}
        </form>
      </Modal>

      {cropSrc && (
        <ImageCropModal
          src={cropSrc}
          title="Crop the group icon"
          fileName="group-icon.jpg"
          onCancel={() => {
            URL.revokeObjectURL(cropSrc)
            setCropSrc('')
          }}
          onCrop={applyCrop}
        />
      )}
    </>
  )
}