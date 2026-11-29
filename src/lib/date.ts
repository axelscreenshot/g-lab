const DAY = 86_400_000

export function isoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDays(days: number, from: Date = new Date()): string {
  return isoDate(new Date(from.getTime() + days * DAY))
}

export function todayIso(): string {
  return isoDate(new Date())
}

export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

/** Deadline moment: 23:59 WIB (UTC+7) on the given date. */
export function deadlineMoment(iso: string): Date {
  return new Date(`${iso}T23:59:00+07:00`)
}

export function formatShort(iso: string): string {
  return parseDate(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  })
}

export function formatLong(iso: string): string {
  return parseDate(iso).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  })
}

export function formatToday(date: Date = new Date()): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

export function daysUntil(iso: string): number {
  const target = parseDate(iso).getTime()
  const now = parseDate(todayIso()).getTime()
  return Math.round((target - now) / DAY)
}

export type DueTone = 'overdue' | 'soon' | 'normal' | 'neutral'

export function dueTone(iso: string, done: boolean): DueTone {
  if (done) return 'neutral'
  const diff = daysUntil(iso)
  if (diff < 0) return 'overdue'
  if (diff <= 2) return 'soon'
  return 'normal'
}

export function formatClock(date: Date): string {
  return date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function logTimeLabel(iso: string): string {
  const then = new Date(iso)
  const now = new Date()
  const sameDay = then.toDateString() === now.toDateString()
  const yesterday = new Date(now.getTime() - DAY)
  const isYesterday = then.toDateString() === yesterday.toDateString()
  const time = formatClock(then)
  if (sameDay) return `Today · ${time}`
  if (isYesterday) return `Yesterday · ${time}`
  const day = then.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  })
  return `${day} · ${time}`
}

export interface Countdown {
  expired: boolean
  days: number
  hours: number
  minutes: number
  seconds: number
}

export function countdownTo(target: Date, now: Date = new Date()): Countdown {
  const diff = target.getTime() - now.getTime()
  if (diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 }
  }
  const seconds = Math.floor(diff / 1000)
  return {
    expired: false,
    days: Math.floor(seconds / 86400),
    hours: Math.floor((seconds % 86400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
  }
}
