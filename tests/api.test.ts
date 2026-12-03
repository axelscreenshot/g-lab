import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = Number(process.env.TEST_API_PORT ?? 5199)
const SECOND_PORT = PORT + 1
const DATA_DIR = mkdtempSync(join(tmpdir(), 'glab-api-test-'))
const BASE = `http://127.0.0.1:${PORT}`
const SECOND_BASE = `http://127.0.0.1:${SECOND_PORT}`
let server: ReturnType<typeof Bun.spawn> | null = null
let secondServer: ReturnType<typeof Bun.spawn> | null = null

async function waitForApi(base: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${base}/api/health`)
      if (response.ok) return
    } catch {
      /* still booting */
    }
    await Bun.sleep(100)
  }
  throw new Error(`The test API at ${base} did not start in time.`)
}

beforeAll(async () => {
  const testEnv = {
    ...process.env,
    GLAB_DATA_DIR: DATA_DIR,
    GLAB_DEV_RESET: '0',
    // Removal handover must not reach out to Gemini inside the test run.
    GEMINI_API_KEY: '',
  }

  server = Bun.spawn(['bun', 'server/index.ts'], {
    env: { ...testEnv, GLAB_API_PORT: String(PORT) },
    stdout: 'ignore',
    stderr: 'ignore',
  })
  await waitForApi(BASE)

  secondServer = Bun.spawn(['bun', 'server/index.ts'], {
    env: { ...testEnv, GLAB_API_PORT: String(SECOND_PORT) },
    stdout: 'ignore',
    stderr: 'ignore',
  })
  await waitForApi(SECOND_BASE)
})

afterAll(async () => {
  server?.kill()
  await server?.exited
  secondServer?.kill()
  await secondServer?.exited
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
    sessionUserId: string | null
    members: { id: string; name: string; bio?: string; username?: string; avatarUrl?: string }[]
    rooms: {
      id: string
      title?: string
      code?: string
      memberIds?: string[]
      description: string
      icon?: { id: string }
      tasks: {
        id: string
        title: string
        status: string
        assignees?: string[]
        submissions: { id: string }[]
      }[]
      messages?: { id: string; memberId: string; body: string; attachment?: { id: string } }[]
    }[]
    directMessages?: {
      id: string
      memberId: string
      recipientId?: string
      body: string
      attachment?: { id: string }
    }[]
    myTasks?: {
      id: string
      title: string
      description?: string
      color: string
      due: string | null
      done: boolean
      attachment?: { id: string; name: string; url: string }
    }[]
  }
}

async function post(cookie: string, path: string, body?: unknown) {
  return postTo(BASE, cookie, path, body)
}

async function patch(cookie: string, path: string, body: unknown) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'PATCH',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, data: await response.json().catch(() => ({})) }
}

async function postTo(base: string, cookie: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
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

describe('room chat', () => {
  test('keeps room messages and rejects empty messages', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')

    expect((await post(leader, '/api/rooms/room-hci/messages', { body: '   ' })).status).toBe(400)
    expect((await post(leader, '/api/rooms/room-hci/messages', { body: 'Hello team' })).status).toBe(
      200,
    )

    const board = await state(leader)
    const hci = board.rooms.find((room) => room.id === 'room-hci')
    expect(hci?.messages?.some((message) => message.body === 'Hello team')).toBe(true)
  })
})

describe('direct messages', () => {
  test('members can message each other privately', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const member = await signIn('yosua@university.edu')

    expect((await post(leader, '/api/dms/yosua/messages', { body: '  ' })).status).toBe(400)
    expect((await post(leader, '/api/dms/yosua/messages', { body: 'DM hello' })).status).toBe(200)

    const leaderBoard = await state(leader)
    expect(
      leaderBoard.directMessages?.some(
        (message) => message.body === 'DM hello' && message.recipientId === 'yosua',
      ),
    ).toBe(true)

    const memberBoard = await state(member)
    expect(
      memberBoard.directMessages?.some(
        (message) => message.body === 'DM hello' && message.memberId === 'rafael',
      ),
    ).toBe(true)
  })
})

describe('personal tasks', () => {
  test('keeps each to-do list private and reschedules tasks by date', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const other = await signIn('yosua@university.edu')

    const created = await post(leader, '/api/my-tasks', {
      title: 'Draft the HCI outline',
      description: 'Outline the research questions and methods.',
      color: 'violet',
      due: '2026-12-10',
    })
    expect(created.status).toBe(200)

    let board = await state(leader)
    const task = board.myTasks?.find((item) => item.title === 'Draft the HCI outline')
    expect(task?.due).toBe('2026-12-10')
    expect(task?.done).toBe(false)
    expect(task?.description).toBe('Outline the research questions and methods.')
    expect(task?.color).toBe('violet')

    // Personal tasks never leak into another member's state.
    expect((await state(other)).myTasks?.some((item) => item.id === task?.id)).toBe(false)
    expect(
      (await patch(other, `/api/my-tasks/${task?.id}`, { title: 'Hijacked' })).status,
    ).toBe(404)

    expect(
      (await patch(leader, `/api/my-tasks/${task?.id}`, { due: '2026-12-18', done: true })).status,
    ).toBe(200)
    board = await state(leader)
    const updated = board.myTasks?.find((item) => item.id === task?.id)
    expect(updated?.due).toBe('2026-12-18')
    expect(updated?.done).toBe(true)

    // Dropping the task back on the backlog clears its deadline.
    expect((await patch(leader, `/api/my-tasks/${task?.id}`, { due: null })).status).toBe(200)
    expect((await state(leader)).myTasks?.find((item) => item.id === task?.id)?.due).toBeNull()

    const removed = await fetch(`${BASE}/api/my-tasks/${task?.id}`, {
      method: 'DELETE',
      headers: { cookie: leader },
    })
    expect(removed.status).toBe(200)
    expect((await state(leader)).myTasks?.some((item) => item.id === task?.id)).toBe(false)
  })

  test('keeps task attachments private and removes them with their task', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const other = await signIn('yosua@university.edu')
    const form = new FormData()
    form.append('file', new Blob(['task attachment'], { type: 'application/octet-stream' }), 'notes.bin')
    const uploaded = await fetch(`${BASE}/api/uploads`, {
      method: 'POST',
      headers: { cookie: leader },
      body: form,
    })
    expect(uploaded.status).toBe(200)
    const uploadedFile = (await uploaded.json()) as { file?: { id: string } }
    expect(uploadedFile.file?.id).toBeTruthy()

    const created = await post(leader, '/api/my-tasks', {
      title: 'Review attached notes',
      color: 'amber',
      attachmentFileId: uploadedFile.file?.id,
    })
    expect(created.status).toBe(200)
    const task = (await state(leader)).myTasks?.find((item) => item.title === 'Review attached notes')
    expect(task?.attachment?.name).toBe('notes.bin')
    expect(task?.color).toBe('amber')

    const forbiddenFile = await fetch(`${BASE}${task?.attachment?.url}`, {
      headers: { cookie: other },
    })
    expect(forbiddenFile.status).toBe(403)

    const removed = await fetch(`${BASE}/api/my-tasks/${task?.id}`, {
      method: 'DELETE',
      headers: { cookie: leader },
    })
    expect(removed.status).toBe(200)
    const missingFile = await fetch(`${BASE}${task?.attachment?.url}`, {
      headers: { cookie: leader },
    })
    expect(missingFile.status).toBe(404)
  })
})

describe('chat attachments', () => {
  test('stores an uploaded image on a room message', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const form = new FormData()
    form.append('file', new Blob(['fake image'], { type: 'image/png' }), 'chat.png')
    const uploaded = await fetch(`${BASE}/api/uploads`, {
      method: 'POST',
      headers: { cookie: leader },
      body: form,
    })
    expect(uploaded.status).toBe(200)
    const uploadedFile = (await uploaded.json()) as { file?: { id: string } }
    expect(uploadedFile.file?.id).toBeTruthy()

    const sent = await post(leader, '/api/rooms/room-hci/messages', {
      body: 'Photo from the field',
      attachmentId: uploadedFile.file?.id,
    })
    expect(sent.status).toBe(200)

    const board = await state(leader)
    const message = board.rooms
      .find((room) => room.id === 'room-hci')
      ?.messages?.find((item) => item.body === 'Photo from the field')
    expect(message?.attachment?.id).toBe(uploadedFile.file?.id)
  })
})

describe('profile settings', () => {
  test('separates display name from username and shares a bio and avatar', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')

    const form = new FormData()
    form.append('file', new Blob(['fake avatar'], { type: 'image/png' }), 'avatar.png')
    const uploaded = await fetch(`${BASE}/api/uploads`, {
      method: 'POST',
      headers: { cookie: leader },
      body: form,
    })
    expect(uploaded.status).toBe(200)
    const uploadedFile = (await uploaded.json()) as { file?: { id: string } }
    expect(uploadedFile.file?.id).toBeTruthy()

    const updated = await patch(leader, '/api/profile', {
      displayName: 'Rafael Updated',
      bio: 'HCI researcher and project lead.',
      avatarId: uploadedFile.file?.id,
    })
    expect(updated.status).toBe(200)

    const board = await state(leader)
    const me = board.members.find((member) => member.id === board.sessionUserId)
    expect(me?.name).toBe('Rafael Updated')
    expect(me?.username).toBe('rafael')
    expect(me?.bio).toBe('HCI researcher and project lead.')
    expect(me?.avatarUrl).toBe(`/api/files/${uploadedFile.file?.id}`)

    const member = await signIn('yosua@university.edu')
    const memberBoard = await state(member)
    expect(memberBoard.members.find((entry) => entry.id === me?.id)?.bio).toBe(
      'HCI researcher and project lead.',
    )
    // Contacts elsewhere in the app (direct messages, participants) read avatars
    // from this directory, so a member's latest photo must be present here.
    expect(memberBoard.members.find((entry) => entry.id === me?.id)?.avatarUrl).toBe(
      `/api/files/${uploadedFile.file?.id}`,
    )
    const avatar = await fetch(`${BASE}/api/files/${uploadedFile.file?.id}`, {
      headers: { cookie: member },
    })
    expect(avatar.status).toBe(200)

    // Replacing a photo must not leave the previous upload behind.
    const replacement = new FormData()
    replacement.append('file', new Blob(['second avatar'], { type: 'image/png' }), 'avatar-2.png')
    const replaced = await fetch(`${BASE}/api/uploads`, {
      method: 'POST',
      headers: { cookie: leader },
      body: replacement,
    })
    const replacementFile = (await replaced.json()) as { file?: { id: string } }
    expect(replacementFile.file?.id).toBeTruthy()
    expect(
      (
        await patch(leader, '/api/profile', {
          displayName: 'Rafael Updated',
          bio: 'HCI researcher and project lead.',
          avatarId: replacementFile.file?.id,
        })
      ).status,
    ).toBe(200)
    const stale = await fetch(`${BASE}/api/files/${uploadedFile.file?.id}`, {
      headers: { cookie: leader },
    })
    expect(stale.status).toBe(404)
  })
})

describe('group profile', () => {
  test('lets the leader edit the description and icon, but not regular members', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const member = await signIn('yosua@university.edu')

    const updated = await patch(leader, '/api/rooms/room-se/profile', {
      title: 'Software Engineering Studio',
      description: 'Designing a calmer campus experience together.',
    })
    expect(updated.status).toBe(200)

    const board = await state(leader)
    const project = board.rooms.find((room) => room.id === 'room-se')
    expect(project?.title).toBe('Software Engineering Studio')
    expect(project?.description).toBe('Designing a calmer campus experience together.')

    expect(
      (await patch(member, '/api/rooms/room-se/profile', { description: 'Not allowed' })).status,
    ).toBe(403)

    const form = new FormData()
    form.append('file', new Blob(['group icon'], { type: 'image/png' }), 'group.png')
    const uploaded = await fetch(`${BASE}/api/uploads`, {
      method: 'POST',
      headers: { cookie: leader },
      body: form,
    })
    const uploadedFile = (await uploaded.json()) as { file?: { id: string } }
    expect(uploadedFile.file?.id).toBeTruthy()

    const iconUpdate = await patch(leader, '/api/rooms/room-se/profile', {
      iconId: uploadedFile.file?.id,
    })
    expect(iconUpdate.status).toBe(200)

    const after = await state(member)
    expect(after.rooms.find((room) => room.id === 'room-se')?.icon?.id).toBe(uploadedFile.file?.id)
    expect(
      (
        await fetch(`${BASE}/api/files/${uploadedFile.file?.id}`, {
          headers: { cookie: member },
        })
      ).status,
    ).toBe(200)
  })
})

describe('member removal', () => {
  test('the leader removes a member and hands over only their tasks', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const member = await signIn('yosua@university.edu')
    const leaderId = (await state(leader)).sessionUserId

    const created = await post(leader, '/api/rooms', { title: 'Removal lab', description: 'temp' })
    expect(created.status).toBe(200)
    const roomId = created.data.roomId as string
    const code = (await state(leader)).rooms.find((room) => room.id === roomId)?.code
    expect(code).toBeTruthy()

    expect((await post(member, '/api/rooms/join', { code })).status).toBe(200)
    expect(
      (
        await post(leader, `/api/rooms/${roomId}/tasks`, {
          title: 'Hand over me',
          description: '',
          category: 'CODE',
          priority: 'high',
          points: 3,
          due: '2026-12-20',
          assignees: ['yosua'],
        })
      ).status,
    ).toBe(200)

    const remove = (body: unknown, actor: string) =>
      fetch(`${BASE}/api/rooms/${roomId}/members/yosua`, {
        method: 'DELETE',
        headers: { cookie: actor, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })

    // A regular member cannot remove someone else.
    expect((await remove({ taskAction: 'reassign' }, member)).status).toBe(403)

    // The leader cannot be removed either.
    expect(
      (await fetch(`${BASE}/api/rooms/${roomId}/members/${leaderId}`, {
        method: 'DELETE',
        headers: { cookie: leader, 'content-type': 'application/json' },
        body: JSON.stringify({ taskAction: 'reassign' }),
      })).status,
    ).toBe(403)

    const result = await remove({ taskAction: 'reassign' }, leader)
    expect(result.status).toBe(200)

    const after = await state(leader)
    const room = after.rooms.find((item) => item.id === roomId)
    expect(room?.memberIds).not.toContain('yosua')
    expect(room?.tasks.find((item) => item.title === 'Hand over me')?.assignees).toEqual([
      leaderId,
    ])
  })

  test('the leader can delete the removed member tasks instead', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const member = await signIn('yosua@university.edu')

    const created = await post(leader, '/api/rooms', { title: 'Removal lab 2', description: 'temp' })
    const roomId = created.data.roomId as string
    const code = (await state(leader)).rooms.find((room) => room.id === roomId)?.code
    expect((await post(member, '/api/rooms/join', { code })).status).toBe(200)
    expect(
      (
        await post(leader, `/api/rooms/${roomId}/tasks`, {
          title: 'Delete with me',
          description: '',
          category: 'DOCS',
          priority: 'low',
          points: 2,
          due: '2026-12-22',
          assignees: ['yosua'],
        })
      ).status,
    ).toBe(200)

    const response = await fetch(`${BASE}/api/rooms/${roomId}/members/yosua`, {
      method: 'DELETE',
      headers: { cookie: leader, 'content-type': 'application/json' },
      body: JSON.stringify({ taskAction: 'delete' }),
    })
    expect(response.status).toBe(200)

    const after = await state(leader)
    const room = after.rooms.find((item) => item.id === roomId)
    expect(room?.memberIds).not.toContain('yosua')
    expect(room?.tasks.some((item) => item.title === 'Delete with me')).toBe(false)
  })
})

describe('AI planning permissions', () => {
  test('only the project leader can generate tasks for a room', async () => {
    const member = await signIn('rafaelyosifian@university.edu')
    const planned = await post(member, '/api/rooms/room-hci/ai/split', {
      notes: 'Draft tasks for the survey report',
      count: 3,
    })
    expect(planned.status).toBe(403)
  })

  test('only the project leader can split an existing task into steps', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const member = await signIn('yosua@university.edu')
    const taskId = (await state(leader)).rooms
      .find((room) => room.id === 'room-se')
      ?.tasks[0]?.id
    expect(taskId).toBeTruthy()

    const denied = await post(member, `/api/tasks/${taskId}/ai/split`, { count: 3 })
    expect(denied.status).toBe(403)
  })

  test('splitting an unknown task reports a missing task', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const missing = await post(leader, '/api/tasks/no-such-task/ai/split', { count: 3 })
    expect(missing.status).toBe(404)
  })
})

describe('presence sessions', () => {
  test('marks a member offline as soon as their last tab leaves', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const board = await state(leader)
    const memberId = board.sessionUserId
    expect(memberId).toBeTruthy()

    const online = await post(leader, '/api/presence', { clientId: 'test-tab-a' })
    expect(online.status).toBe(200)
    expect(online.data.online).toContain(memberId)

    const offline = await post(leader, '/api/presence/leave', { clientId: 'test-tab-a' })
    expect(offline.status).toBe(200)
    expect(offline.data.online).not.toContain(memberId)
  })
})

describe('presence persistence', () => {
  test('shares presence between server instances', async () => {
    const leader = await signIn('rafaelyosifian@university.edu')
    const memberId = (await state(leader)).sessionUserId
    expect(memberId).toBeTruthy()

    const observer = await signIn('yosua@university.edu')
    const observerId = (await state(observer)).sessionUserId
    expect(observerId).toBeTruthy()

    const online = await post(leader, '/api/presence', { clientId: 'cross-instance-tab' })
    expect(online.status).toBe(200)
    expect(online.data.online).toContain(memberId)

    // The second process sees the first process's row in the shared database.
    const observed = await postTo(SECOND_BASE, observer, '/api/presence', {
      clientId: 'observer-tab',
    })
    expect(observed.status).toBe(200)
    expect(observed.data.online).toContain(memberId)
    expect(observed.data.online).toContain(observerId)

    const offline = await postTo(SECOND_BASE, leader, '/api/presence/leave', {
      clientId: 'cross-instance-tab',
    })
    expect(offline.status).toBe(200)
    expect(offline.data.online).not.toContain(memberId)
    expect(offline.data.online).toContain(observerId)

    await postTo(SECOND_BASE, observer, '/api/presence/leave', { clientId: 'observer-tab' })
  })
})
