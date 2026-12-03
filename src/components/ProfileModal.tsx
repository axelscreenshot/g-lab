import { AtSign, UserRound } from 'lucide-react'
import type { Member } from '../types'
import { Avatar, Modal } from './ui'

export function MemberProfileModal({
  member,
  onClose,
}: {
  member: Member
  onClose: () => void
}) {
  return (
    <Modal
      title="Member profile"
      subtitle="Public details shared with everyone in G-Lab."
      width="sm"
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className="secondary-btn">
          Close
        </button>
      }
    >
      <div className="flex flex-col items-center border border-slate-200 bg-slate-50/70 px-5 py-7 text-center">
        <Avatar member={member} size="2xl" ring />
        <h3 className="mt-3 text-lg font-extrabold tracking-tight text-slate-950">
          {member.name}
        </h3>
        <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-slate-400">
          <AtSign size={11} />
          {member.username ?? member.id}
        </p>
      </div>

      <div className="mt-4">
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.12em] text-slate-400">
          <UserRound size={11} /> Bio
        </p>
        <p className="mt-2 min-h-[72px] whitespace-pre-wrap break-words border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600">
          {member.bio || 'This member has not added a bio yet.'}
        </p>
      </div>
    </Modal>
  )
}