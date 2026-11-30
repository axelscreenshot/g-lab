import type { Member, Priority, Room, Status, Task } from '../types'
import { daysUntil, deadlineMoment, formatShort, isoDate, todayIso } from './date'

export const COLOR_HEX: Record<string, string> = {
  'bg-teal-600': '#0d9488',
  'bg-sky-500': '#0ea5e9',
  'bg-emerald-500': '#10b981',
  'bg-amber-500': '#f59e0b',
  'bg-rose-500': '#f43f5e',
  'bg-violet-500': '#8b5cf6',
  'bg-indigo-500': '#6366f1',
}

export const PRIORITY_META: Record<Priority, { label: string; dot: string; text: string }> = {
  high: { label: 'High', dot: 'bg-rose-500', text: 'text-rose-500' },
  med: { label: 'Med', dot: 'bg-amber-500', text: 'text-amber-500' },
  low: { label: 'Low', dot: 'bg-slate-300', text: 'text-slate-400' },
}

export const STATUS_META = [
  { id: 'todo', label: 'To-do', dot: 'bg-slate-400' },
  { id: 'progress', label: 'In progress', dot: 'bg-amber-500' },
  { id: 'approval', label: 'Waiting for approval', dot: 'bg-sky-500' },
  { id: 'done', label: 'Done', dot: 'bg-emerald-500' },
] as const

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'To-do',
  progress: 'In progress',
  approval: 'Waiting for approval',
  done: 'Done',
}

export function progressTone(pct: number) {
  if (pct < 35) {
    return {
      icon: 'bg-rose-50 text-rose-600',
      bar: 'bg-rose-500',
      text: 'text-rose-600',
      dot: 'bg-rose-500',
    }
  }
  if (pct < 70) {
    return {
      icon: 'bg-amber-50 text-amber-600',
      bar: 'bg-amber-500',
      text: 'text-amber-600',
      dot: 'bg-amber-500',
    }
  }
  return {
    icon: 'bg-emerald-50 text-emerald-600',
    bar: 'bg-emerald-500',
    text: 'text-emerald-600',
    dot: 'bg-emerald-500',
  }
}

export interface Progress {
  done: number
  total: number
  pct: number
}

export function roomProgress(room: Room): Progress {
  const total = room.tasks.length
  const done = room.tasks.filter((t) => t.status === 'done').length
  return { done, total, pct: total === 0 ? 0 : Math.round((done / total) * 100) }
}

export function openTasks(room: Room): Task[] {
  return room.tasks.filter((t) => t.status !== 'done')
}

export function memberById(members: Member[], id: string): Member | undefined {
  return members.find((m) => m.id === id)
}

/**
 * Workload is the total effort a member has been assigned, not the effort that
 * happens to be unfinished. Completed tasks keep their points so finishing work
 * never makes someone look less loaded than they were.
 *
 * Total and ideal are derived from the per-member rows, so they always match the
 * bars: unassigned tasks count for nobody, and a shared task credits each of its
 * assignees in full.
 */
export function workload(room: Room, members: Member[]) {
  const tasks = room.tasks
  const people = room.memberIds
    .map((id) => memberById(members, id))
    .filter((m): m is Member => Boolean(m))
  const rows = people.map((member) => {
    const points = tasks
      .filter((t) => t.assignees.includes(member.id))
      .reduce((sum, t) => sum + t.points, 0)
    return { member, points }
  })
  const totalPoints = rows.reduce((sum, row) => sum + row.points, 0)
  const ideal = people.length ? totalPoints / people.length : 0

  return {
    ideal,
    totalPoints,
    rows: rows.map((row) => ({
      ...row,
      share: totalPoints === 0 ? 0 : Math.round((row.points / totalPoints) * 100),
    })),
  }
}

export function balanceScore(room: Room, members: Member[]): number {
  const { rows, ideal } = workload(room, members)
  if (!rows.length || ideal === 0) return 100
  const deviation =
    rows.reduce((sum, row) => sum + Math.abs(row.points - ideal), 0) / rows.length
  return Math.max(0, Math.min(100, Math.round(100 - (deviation / ideal) * 100)))
}

/**
 * Splits 100% across counted shares so the numbers always add up, even when a
 * completed task credits more than one assignee. Leftover points from rounding
 * go to the largest remainders first.
 */
function sharePercents(counts: number[]): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0)
  if (total === 0) return counts.map(() => 0)

  const exact = counts.map((count) => (count / total) * 100)
  const shares = exact.map(Math.floor)
  let remaining = 100 - shares.reduce((sum, value) => sum + value, 0)
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder)

  for (let i = 0; remaining > 0; i += 1, remaining -= 1) {
    shares[byRemainder[i % byRemainder.length].index] += 1
  }
  return shares
}

export function contribution(room: Room, members: Member[]) {
  const done = room.tasks.filter((t) => t.status === 'done')
  const people = room.memberIds
    .map((id) => memberById(members, id))
    .filter((m): m is Member => Boolean(m))
  const counts = people.map(
    (member) => done.filter((task) => task.assignees.includes(member.id)).length,
  )
  const pcts = sharePercents(counts)

  const rows = people
    .map((member, index) => ({ member, count: counts[index], pct: pcts[index] }))
    .sort((a, b) => b.count - a.count)

  return { done: done.length, rows }
}

export function completedToday(room: Room): number {
  const today = todayIso()
  return room.tasks.filter(
    (t) => t.status === 'done' && t.completedAt && isoDate(new Date(t.completedAt)) === today,
  ).length
}

export function upcomingDeadlines(room: Room) {
  const open = openTasks(room)
  const now = Date.now()
  const overdue = open.filter((t) => daysUntil(t.due) < 0).length
  const within24 = open.filter((t) => {
    const moment = deadlineMoment(t.due).getTime()
    return moment >= now && moment - now <= 86_400_000
  }).length
  const next7 = open.filter((t) => {
    const diff = daysUntil(t.due)
    return diff >= 0 && diff <= 7
  }).length
  return { count: next7, overdue, within24 }
}

export function taskRecap(room: Room, members: Member[]): string {
  const { done, total, pct } = roomProgress(room)
  const lines: string[] = []
  lines.push(`G-Lab Project Recap — ${room.title}`)
  lines.push('')
  lines.push(`Team progress: ${pct}% complete (${done}/${total} tasks done)`)
  lines.push('')

  const order: Array<{ status: Task['status']; label: string }> = [
    { status: 'todo', label: 'TO-DO' },
    { status: 'progress', label: 'IN PROGRESS' },
    { status: 'approval', label: 'WAITING FOR APPROVAL' },
  ]

  for (const bucket of order) {
    const tasks = room.tasks
      .filter((t) => t.status === bucket.status)
      .sort((a, b) => a.due.localeCompare(b.due))
    for (const t of tasks) {
      const names = t.assignees
        .map((id) => memberById(members, id)?.name ?? id)
        .join(', ')
      lines.push(`${bucket.label} · ${t.title}`)
      lines.push(`→ ${names || 'Unassigned'} · Due ${formatShort(t.due)}`)
      lines.push('')
    }
  }

  lines.push("Let's keep the momentum going!")
  return lines.join('\n')
}

export function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'GL'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

export const AVATAR_COLORS = [
  'bg-teal-600',
  'bg-sky-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-violet-500',
  'bg-indigo-500',
]

export function nextAvatarColor(existing: Member[]): string {
  const used = new Set(existing.map((m) => m.color))
  return AVATAR_COLORS.find((c) => !used.has(c)) ?? AVATAR_COLORS[existing.length % AVATAR_COLORS.length]
}
