import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = Number(process.env.TEST_API_PORT ?? 5199)
const DATA_DIR = mkdtempSync(join(tmpdir(), 'glab-api-test-'))
const BASE = `http://127.0.0.1:${PORT}`
let server: ReturnType<typeof Bun.spawn> | null = null

beforeAll(async () => {
  server = Bun.spawn(['bun', 'server/index.ts'], {
    env: {
      ...process.env,
      GLAB_API_PORT: String(PORT),
      GLAB_DATA_DIR: DATA_DIR,
      GLAB_DEV_RESET: '0',
    },
    stdout: 'ignore',
    stderr: 'ignore',
  })

  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`)
      if (response.ok) return
    } catch {
      /* still booting */
    }
    await Bun.sleep(100)
  }
  throw new Error('The test API did not start in time.')
})

afterAll(async () => {
  server?.kill()
  await server?.exited
  // Windows can hold the SQLite handle for a moment after the process exits.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      rmSync(DATA_DIR, { recursive: true, force: true })
      return
    } catch {
      await Bun.sleep(100)
    }
  }
})

async function signIn(identifier: string): Promise<string> {
  const response = await fetch(`${BASE}/api/auth/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier, password: 'glab1234' }),
  })
  expect(response.status).toBe(200)
  return (response.headers.get('set-cookie') ?? '').split(';')[0]
}

async function state(cookie: string) {
  const response = await fetch(`${BASE}/api/state`, { headers: { cookie } })
  expect(response.status).toBe(200)
  return (await response.json()).state as {
    rooms: {
      id: string
      tasks: { id: string; title: string; status: string; submissions: { id: string }[] }[]
    }[]
  }
}

async function post(cookie: string, path: string, body?: unknown) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      cookie,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, data: await response.json().catch(() => ({})) }
}

async function upload(cookie: string, taskId: string) {
  const form = new FormData()
  form.append('file', new Blob(['smoke evidence\n'], { type: 'text/plain' }), 'evidence.txt')
  const response = await fetch(`${BASE}/api/tasks/${taskId}/submissions`, {
    method: 'POST',
    headers: { cookie },
    body: form,
  })
  return response.status
}

describe('approval workflow', () => {
  test('leader creates, member submits and leader approves', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const member = await signIn('yosua@university.edu')

    const created = await post(leader, '/api/rooms/room-se/tasks', {
      title: 'API smoke task',
      category: 'DOCS',
      priority: 'med',
      points: 2,
      assignees: ['rafael'],
    })
    expect(created.status).toBe(200)

    let board = await state(leader)
    const task = board.rooms
      .find((room) => room.id === 'room-se')
      ?.tasks.find((item) => item.title === 'API smoke task')
    expect(task).toBeDefined()
    if (!task) return

    expect((await post(leader, `/api/tasks/${task.id}/status`, { status: 'progress' })).status).toBe(
      200,
    )
    expect(await upload(leader, task.id)).toBe(200)
    expect((await post(leader, `/api/tasks/${task.id}/status`, { status: 'approval' })).status).toBe(
      200,
    )

    // Only the project leader can approve submitted work.
    expect((await post(member, `/api/tasks/${task.id}/status`, { status: 'done' })).status).toBe(403)
    expect((await post(leader, `/api/tasks/${task.id}/status`, { status: 'done' })).status).toBe(200)

    board = await state(leader)
    const approved = board.rooms
      .find((room) => room.id === 'room-se')
      ?.tasks.find((item) => item.id === task.id)
    expect(approved?.status).toBe('done')
    expect(approved?.submissions).toHaveLength(1)

    // Submitted files are locked once work is approved.
    const deletion = await fetch(
      `${BASE}/api/tasks/${task.id}/submissions/${approved?.submissions[0].id}`,
      { method: 'DELETE', headers: { cookie: leader } },
    )
    expect(deletion.status).toBe(409)

    // Reopening approved work goes back to In progress, and only the leader can do it.
    expect((await post(member, `/api/tasks/${task.id}/move`, { direction: -1 })).status).toBe(
      403,
    )
    expect((await post(leader, `/api/tasks/${task.id}/move`, { direction: -1 })).status).toBe(
      200,
    )
    board = await state(leader)
    const reopened = board.rooms
      .find((room) => room.id === 'room-se')
      ?.tasks.find((item) => item.id === task.id)
    expect(reopened?.status).toBe('progress')

    // Members cannot add tasks.
    const forbidden = await post(member, '/api/rooms/room-se/tasks', {
      title: 'Member task',
      category: 'DOCS',
      priority: 'low',
      points: 1,
    })
    expect(forbidden.status).toBe(403)
  })
})

describe('backup tools', () => {
  test('leader imports tasks and resets only their own room', async () => {
    const leader = await signIn('yosua@university.edu')
    const other = await signIn('rafaelyosifian@university.edu')

    const imported = await post(leader, '/api/rooms/room-hci/import', {
      tasks: [
        {
          title: 'Imported from backup',
          category: 'DOCS',
          priority: 'high',
          points: 3,
          due: '2026-12-20',
          status: 'progress',
          assignees: ['Rafael'],
          comments: [{ author: 'Rafael', body: 'Restored comment', at: '2026-11-20T10:00:00.000Z' }],
        },
      ],
    })
    expect(imported.status).toBe(200)

    let board = await state(leader)
    const hci = board.rooms.find((room) => room.id === 'room-hci')
    const task = hci?.tasks.find((item) => item.title === 'Imported from backup')
    expect(task?.status).toBe('progress')

    // A non-leader cannot wipe someone else's room.
    expect((await post(other, '/api/rooms/room-hci/reset')).status).toBe(403)

    const reset = await post(leader, '/api/rooms/room-hci/reset')
    expect(reset.status).toBe(200)

    board = await state(leader)
    const cleared = board.rooms.find((room) => room.id === 'room-hci')
    expect(cleared).toBeDefined()
    expect(cleared?.tasks).toHaveLength(0)
  })
})

describe('password reset', () => {
  test('does not generate or accept reset codes when development reset is disabled', async () => {
    const request = await post('', '/api/auth/reset/request', {
      identifier: 'rafaelyosifian@university.edu',
    })
    expect(request.status).toBe(503)
    expect(request.data.devCode).toBeUndefined()

    const confirmation = await post('', '/api/auth/reset/confirm', {
      identifier: 'rafaelyosifian@university.edu',
      code: '123456',
      password: 'changed-password',
    })
    expect(confirmation.status).toBe(503)
  })
})
