import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { db } from './db'

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const RESET_TTL_MS = 15 * 60 * 1000
export const SESSION_COOKIE = 'glab_session'

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') }
}

export function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const candidate = scryptSync(password, salt, 64)
  const expected = Buffer.from(expectedHex, 'hex')
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

export function createSession(memberId: string): string {
  const token = randomBytes(32).toString('hex')
  db.prepare('INSERT INTO sessions (token, member_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    memberId,
    Date.now() + SESSION_TTL_MS,
  )
  return token
}

export function destroySession(request: Request) {
  const token = cookieValue(request, SESSION_COOKIE)
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

export function sessionMember(request: Request): string | null {
  const token = cookieValue(request, SESSION_COOKIE)
  if (!token) return null

  const row = db
    .prepare('SELECT member_id, expires_at FROM sessions WHERE token = ?')
    .get(token) as { member_id: string; expires_at: number } | null
  if (!row) return null

  if (row.expires_at <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  return row.member_id
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(
    SESSION_TTL_MS / 1000,
  )}`
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
}

export function createResetCode(memberId: string): string {
  const code = String(Math.floor(100000 + Math.random() * 900000))
  db.prepare(
    `INSERT INTO reset_codes (member_id, code, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at`,
  ).run(memberId, code, Date.now() + RESET_TTL_MS)
  return code
}

export function verifyResetCode(memberId: string, code: string): boolean {
  const row = db
    .prepare('SELECT code, expires_at FROM reset_codes WHERE member_id = ?')
    .get(memberId) as { code: string; expires_at: number } | null
  if (!row || row.expires_at <= Date.now()) return false
  return row.code === code
}

export function clearResetCode(memberId: string) {
  db.prepare('DELETE FROM reset_codes WHERE member_id = ?').run(memberId)
}

export function updatePassword(memberId: string, password: string) {
  const { salt, hash } = hashPassword(password)
  db.prepare('UPDATE accounts SET password_hash = ?, salt = ? WHERE member_id = ?').run(
    hash,
    salt,
    memberId,
  )
}
