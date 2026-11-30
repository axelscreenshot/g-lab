import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { dbGet, dbRun } from './db'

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

export async function createSession(memberId: string): Promise<string> {
  const token = randomBytes(32).toString('hex')
  await dbRun('INSERT INTO sessions (token, member_id, expires_at) VALUES (?, ?, ?)',
    token,
    memberId,
    Date.now() + SESSION_TTL_MS,
  )
  return token
}

export async function destroySession(request: Request): Promise<void> {
  const token = cookieValue(request, SESSION_COOKIE)
  if (token) await dbRun('DELETE FROM sessions WHERE token = ?', token)
}

export async function sessionMember(request: Request): Promise<string | null> {
  const token = cookieValue(request, SESSION_COOKIE)
  if (!token) return null

  const row = await dbGet<{ member_id: string; expires_at: number }>(
    'SELECT member_id, expires_at FROM sessions WHERE token = ?',
    token,
  )
  if (!row) return null

  if (Number(row.expires_at) <= Date.now()) {
    await dbRun('DELETE FROM sessions WHERE token = ?', token)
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

export async function createResetCode(memberId: string): Promise<string> {
  const code = String(Math.floor(100000 + Math.random() * 900000))
  await dbRun(
    `INSERT INTO reset_codes (member_id, code, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at`,
    memberId,
    code,
    Date.now() + RESET_TTL_MS,
  )
  return code
}

export async function verifyResetCode(memberId: string, code: string): Promise<boolean> {
  const row = await dbGet<{ code: string; expires_at: number }>(
    'SELECT code, expires_at FROM reset_codes WHERE member_id = ?',
    memberId,
  )
  if (!row || Number(row.expires_at) <= Date.now()) return false
  return row.code === code
}

export async function clearResetCode(memberId: string): Promise<void> {
  await dbRun('DELETE FROM reset_codes WHERE member_id = ?', memberId)
}

export async function updatePassword(memberId: string, password: string): Promise<void> {
  const { salt, hash } = hashPassword(password)
  await dbRun(
    'UPDATE accounts SET password_hash = ?, salt = ? WHERE member_id = ?',
    hash,
    salt,
    memberId,
  )
}
