import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Category, Priority, Status, Tone } from '../src/types'
import { hashPassword } from './auth'
import { UPLOAD_DIR, bumpVersion, db } from './db'

export const DEMO_EMAIL = 'rafaelyosifian@university.edu'
export const DEMO_USERNAME = 'rafael'
export const DEMO_PASSWORD = 'glab1234'

const WALKTHROUGH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <rect width="960" height="540" fill="#0f172a"/>
  <rect x="48" y="48" width="864" height="444" rx="16" fill="#ffffff"/>
  <text x="88" y="120" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#0f172a">Prototype walkthrough</text>
  <text x="88" y="154" font-family="Arial, sans-serif" font-size="16" fill="#64748b">G-Lab · Software Engineering Final Report</text>
  <line x1="88" y1="186" x2="872" y2="186" stroke="#e2e8f0"/>
  <text x="88" y="238" font-family="Arial, sans-serif" font-size="18" font-weight="700" fill="#0d9488">01  Leader plans the work</text>
  <text x="88" y="268" font-family="Arial, sans-serif" font-size="14" fill="#475569">Create tasks manually or use the Gemini-assisted split to balance the workload.</text>
  <text x="88" y="322" font-family="Arial, sans-serif" font-size="18" font-weight="700" fill="#0d9488">02  Members move work forward</text>
  <text x="88" y="352" font-family="Arial, sans-serif" font-size="14" fill="#475569">Attach the finished file, then submit the task for approval.</text>
  <text x="88" y="406" font-family="Arial, sans-serif" font-size="18" font-weight="700" fill="#0d9488">03  Leader reviews and approves</text>
  <text x="88" y="436" font-family="Arial, sans-serif" font-size="14" fill="#475569">Download the submitted file, approve it, or request a revision.</text>
</svg>`

const DAY = 86_400_000

function isoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDays(days: number): string {
  return isoDate(new Date(Date.now() + days * DAY))
}

const MEMBERS = [
  { id: 'rafael', name: 'Rafael', initials: 'RF', color: 'bg-teal-600', role: 'Project Lead' },
  { id: 'yosua', name: 'Yosua', initials: 'YS', color: 'bg-sky-500', role: 'Visual Design' },
  { id: 'axel', name: 'Axel', initials: 'AX', color: 'bg-emerald-500', role: 'Research' },
  { id: 'ihsan', name: 'Ihsan', initials: 'IH', color: 'bg-amber-500', role: 'Development' },
  { id: 'kirana', name: 'Kirana', initials: 'KR', color: 'bg-rose-500', role: 'Documentation' },
  { id: 'bagas', name: 'Bagas', initials: 'BG', color: 'bg-violet-500', role: 'Quality Assurance' },
  { id: 'nadia', name: 'Nadia', initials: 'ND', color: 'bg-indigo-500', role: 'Backend' },
]

interface SeedTask {
  title: string
  category: Category
  priority: Priority
  assignees: string[]
  dueOffset: number
  points: number
  status: Status
  description?: string
  completedDaysAgo?: number
  submission?: boolean
}

interface SeedRoom {
  id: string
  title: string
  description: string
  code: string
  tone: Tone
  deadlineOffset: number
  ownerId: string
  memberIds: string[]
  tasks: SeedTask[]
}

const ROOMS: SeedRoom[] = [
  {
    id: 'room-se',
    title: 'Software Engineering Final Report',
    description: 'Complete and submit the team’s final software engineering report.',
    code: 'GLAB-8X92',
    tone: 'teal',
    deadlineOffset: 3,
    ownerId: 'rafael',
    memberIds: ['rafael', 'yosua', 'axel', 'ihsan'],
    tasks: [
      { title: 'Define system requirements', category: 'DOCS', priority: 'high', assignees: ['axel'], dueOffset: -4, points: 3, status: 'todo' },
      { title: 'Draft database schema', category: 'CODE', priority: 'med', assignees: ['ihsan'], dueOffset: 1, points: 4, status: 'todo' },
      { title: 'Prepare usability test plan', category: 'DESIGN', priority: 'low', assignees: ['rafael'], dueOffset: 3, points: 2, status: 'todo' },
      { title: 'Build presentation deck', category: 'SLIDES', priority: 'med', assignees: ['yosua'], dueOffset: 2, points: 3, status: 'todo' },
      { title: 'Implement dashboard prototype', category: 'CODE', priority: 'med', assignees: ['ihsan'], dueOffset: 2, points: 5, status: 'progress' },
      { title: 'Analyze survey responses', category: 'DOCS', priority: 'low', assignees: ['axel'], dueOffset: 4, points: 4, status: 'progress' },
      { title: 'Write evaluation chapter', category: 'DOCS', priority: 'low', assignees: ['yosua'], dueOffset: 5, points: 3, status: 'progress' },
      {
        title: 'Prototype walkthrough recording',
        category: 'CODE',
        priority: 'med',
        assignees: ['yosua', 'rafael'],
        dueOffset: -3,
        points: 3,
        status: 'approval',
        description:
          'Record a concise walkthrough of the latest mockup and explain how the frontend implementation will follow the approved flow.',
        submission: true,
      },
      { title: 'Literature review', category: 'DOCS', priority: 'low', assignees: ['axel'], dueOffset: -17, points: 3, status: 'done', completedDaysAgo: 12 },
      { title: 'Project scope & objectives', category: 'DOCS', priority: 'low', assignees: ['rafael'], dueOffset: -16, points: 2, status: 'done', completedDaysAgo: 0 },
      { title: 'Initial wireframes', category: 'DESIGN', priority: 'low', assignees: ['yosua'], dueOffset: -14, points: 3, status: 'done', completedDaysAgo: 9 },
      { title: 'Repository setup', category: 'CODE', priority: 'low', assignees: ['ihsan'], dueOffset: -18, points: 1, status: 'done', completedDaysAgo: 15 },
      { title: 'Interview synthesis', category: 'DOCS', priority: 'low', assignees: ['yosua'], dueOffset: -12, points: 2, status: 'done', completedDaysAgo: 6 },
      { title: 'Research methodology', category: 'DOCS', priority: 'low', assignees: ['rafael'], dueOffset: -10, points: 2, status: 'done', completedDaysAgo: 0 },
    ],
  },
  {
    id: 'room-hci',
    title: 'Human Computer Interaction',
    description: 'Design and evaluate a user-centered campus experience.',
    code: 'GLAB-4KD1',
    tone: 'emerald',
    deadlineOffset: 6,
    ownerId: 'yosua',
    memberIds: ['rafael', 'yosua', 'axel', 'ihsan'],
    tasks: [
      { title: 'Recruit interview participants', category: 'DOCS', priority: 'high', assignees: ['axel'], dueOffset: -6, points: 3, status: 'done', completedDaysAgo: 8 },
      { title: 'Usability test script', category: 'DOCS', priority: 'low', assignees: ['rafael'], dueOffset: -3, points: 2, status: 'done', completedDaysAgo: 3 },
      { title: 'Persona development', category: 'DESIGN', priority: 'med', assignees: ['yosua'], dueOffset: -5, points: 3, status: 'done', completedDaysAgo: 7 },
      { title: 'Journey mapping', category: 'DESIGN', priority: 'med', assignees: ['yosua'], dueOffset: -4, points: 4, status: 'done', completedDaysAgo: 5 },
      { title: 'Prototype usability test', category: 'DESIGN', priority: 'high', assignees: ['rafael'], dueOffset: -1, points: 4, status: 'done', completedDaysAgo: 0 },
      { title: 'Accessibility audit', category: 'CODE', priority: 'med', assignees: ['ihsan'], dueOffset: 4, points: 3, status: 'todo' },
      { title: 'Design system tokens', category: 'DESIGN', priority: 'low', assignees: ['yosua'], dueOffset: 6, points: 2, status: 'todo' },
      { title: 'Heuristic evaluation', category: 'DOCS', priority: 'med', assignees: ['axel'], dueOffset: 3, points: 3, status: 'done', completedDaysAgo: 2 },
    ],
  },
  {
    id: 'room-dm',
    title: 'Data Mining Case Study',
    description: 'Analyze student performance data using predictive models.',
    code: 'GLAB-7QW3',
    tone: 'amber',
    deadlineOffset: 10,
    ownerId: 'axel',
    memberIds: ['rafael', 'axel', 'ihsan', 'kirana', 'nadia'],
    tasks: [
      { title: 'Dataset cleaning', category: 'CODE', priority: 'high', assignees: ['ihsan'], dueOffset: -8, points: 3, status: 'done', completedDaysAgo: 6 },
      { title: 'Feature selection', category: 'CODE', priority: 'med', assignees: ['axel'], dueOffset: -2, points: 4, status: 'done', completedDaysAgo: 4 },
      { title: 'Model training', category: 'CODE', priority: 'high', assignees: ['nadia'], dueOffset: 3, points: 5, status: 'progress' },
      { title: 'Cross-validation', category: 'CODE', priority: 'med', assignees: ['nadia'], dueOffset: 5, points: 3, status: 'todo' },
      { title: 'Cluster analysis', category: 'DOCS', priority: 'low', assignees: ['kirana'], dueOffset: 7, points: 3, status: 'todo' },
      { title: 'Visualization dashboard', category: 'DESIGN', priority: 'med', assignees: ['axel'], dueOffset: 8, points: 4, status: 'todo' },
      { title: 'Final case study writeup', category: 'DOCS', priority: 'low', assignees: ['rafael'], dueOffset: 10, points: 2, status: 'todo' },
    ],
  },
  {
    id: 'room-se-final',
    title: 'Software Engineering Final',
    description: 'Build the final architecture proposal and technical documentation.',
    code: 'GLAB-2NPL',
    tone: 'sky',
    deadlineOffset: 14,
    ownerId: 'ihsan',
    memberIds: ['rafael', 'yosua', 'axel', 'ihsan', 'bagas', 'nadia'],
    tasks: [
      { title: 'Architecture proposal', category: 'DOCS', priority: 'high', assignees: ['rafael'], dueOffset: 2, points: 5, status: 'progress' },
      { title: 'API contract draft', category: 'DOCS', priority: 'med', assignees: ['nadia'], dueOffset: 4, points: 3, status: 'progress' },
      { title: 'Sequence diagrams', category: 'DESIGN', priority: 'low', assignees: ['yosua'], dueOffset: 6, points: 2, status: 'todo' },
      { title: 'Technical documentation', category: 'DOCS', priority: 'med', assignees: ['kirana'], dueOffset: 8, points: 4, status: 'todo' },
      { title: 'Deployment checklist', category: 'CODE', priority: 'med', assignees: ['bagas'], dueOffset: 9, points: 3, status: 'todo' },
      { title: 'Threat model review', category: 'DOCS', priority: 'low', assignees: ['axel'], dueOffset: 11, points: 2, status: 'done', completedDaysAgo: 2 },
      { title: 'Unit test coverage', category: 'CODE', priority: 'med', assignees: ['bagas'], dueOffset: -1, points: 3, status: 'done', completedDaysAgo: 3 },
      { title: 'Frontend prototype', category: 'CODE', priority: 'high', assignees: ['ihsan'], dueOffset: -3, points: 5, status: 'done', completedDaysAgo: 10 },
      { title: 'Database migration plan', category: 'CODE', priority: 'low', assignees: ['nadia'], dueOffset: -4, points: 2, status: 'done', completedDaysAgo: 8 },
      { title: 'Initial requirements', category: 'DOCS', priority: 'low', assignees: ['rafael'], dueOffset: -12, points: 2, status: 'done', completedDaysAgo: 13 },
      { title: 'Risk register', category: 'DOCS', priority: 'low', assignees: ['axel'], dueOffset: -9, points: 2, status: 'done', completedDaysAgo: 11 },
      { title: 'Design review notes', category: 'DESIGN', priority: 'low', assignees: ['yosua'], dueOffset: -6, points: 1, status: 'done', completedDaysAgo: 5 },
    ],
  },
]

const DEMO_TEAM_ROOM: SeedRoom = {
  id: 'room-team-demo',
  title: 'Campus Event App',
  description:
    'Dummy four-person project: Rafael leads Yosua, Axel and Ihsan to ship a campus event discovery app.',
  code: 'GLAB-TEAM',
  tone: 'rose',
  deadlineOffset: 12,
  ownerId: 'rafael',
  memberIds: ['rafael', 'yosua', 'axel', 'ihsan'],
  tasks: [
    {
      title: 'Build event list screen',
      category: 'CODE',
      priority: 'high',
      assignees: ['ihsan'],
      dueOffset: 3,
      points: 5,
      status: 'progress',
      description: 'Implement the scrollable event feed with category chips and search.',
    },
    {
      title: 'Design event detail page',
      category: 'DESIGN',
      priority: 'med',
      assignees: ['yosua'],
      dueOffset: 1,
      points: 4,
      status: 'progress',
      description: 'Cover cover image, schedule, location and the register button states.',
    },
    {
      title: 'Registration form validation',
      category: 'CODE',
      priority: 'med',
      assignees: ['ihsan', 'rafael'],
      dueOffset: 5,
      points: 3,
      status: 'approval',
      description: 'Email format, duplicate registration guard and waitlist confirmation.',
      submission: true,
    },
    {
      title: 'Define event categories',
      category: 'DOCS',
      priority: 'high',
      assignees: ['axel'],
      dueOffset: 2,
      points: 3,
      status: 'todo',
      description: 'Pick the five categories students will browse during the demo.',
    },
    {
      title: 'Write onboarding copy',
      category: 'DOCS',
      priority: 'low',
      assignees: ['rafael'],
      dueOffset: 4,
      points: 2,
      status: 'todo',
    },
    {
      title: 'QA checklist for demo day',
      category: 'DOCS',
      priority: 'med',
      assignees: ['axel', 'rafael'],
      dueOffset: 7,
      points: 3,
      status: 'todo',
    },
    {
      title: 'User interview summary',
      category: 'DOCS',
      priority: 'low',
      assignees: ['axel'],
      dueOffset: -5,
      points: 2,
      status: 'done',
      completedDaysAgo: 6,
    },
    {
      title: 'Brand palette & type scale',
      category: 'DESIGN',
      priority: 'med',
      assignees: ['yosua'],
      dueOffset: -3,
      points: 3,
      status: 'done',
      completedDaysAgo: 4,
    },
    {
      title: 'Project setup & repo',
      category: 'CODE',
      priority: 'low',
      assignees: ['ihsan'],
      dueOffset: -8,
      points: 1,
      status: 'done',
      completedDaysAgo: 8,
    },
    {
      title: 'Kickoff agenda & roles',
      category: 'DOCS',
      priority: 'med',
      assignees: ['rafael'],
      dueOffset: -7,
      points: 2,
      status: 'done',
      completedDaysAgo: 7,
    },
  ],
}

const DEMO_TEAM_BRIEF = `Registration validation notes\n\n- Email format check\n- Duplicate registration guard\n- Waitlist confirmation copy\n- Success state for the demo flow\n`

/**
 * Adds the four-person sample project once. A meta flag keeps it from coming
 * back after the leader deletes the room.
 */
export async function ensureDemoTeamRoom() {
  const seeded = db
    .prepare("SELECT value FROM meta WHERE key = 'demo-team-seeded'")
    .get() as { value: string } | null
  if (seeded) return

  const existing = db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(DEMO_TEAM_ROOM.id)
  if (existing) {
    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('demo-team-seeded', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run()
    return
  }

  const now = Date.now()
  const walkthroughId = 'file-demo-team-brief'
  writeFileSync(join(UPLOAD_DIR, walkthroughId), DEMO_TEAM_BRIEF)

  const insertRoom = db.prepare(
    'INSERT INTO rooms (id, title, description, code, tone, deadline, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const insertRoomMember = db.prepare(
    'INSERT INTO room_members (room_id, member_id) VALUES (?, ?)',
  )
  const insertTask = db.prepare(
    `INSERT INTO tasks (id, room_id, title, description, category, priority, assignees, due, points, status, completed_at, created_at, attachment_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  )
  const insertFile = db.prepare(
    'INSERT INTO files (id, name, type, size, owner_id, room_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
  const insertSubmission = db.prepare(
    'INSERT INTO submissions (id, task_id, member_id, file_id, at) VALUES (?, ?, ?, ?, ?)',
  )
  const insertLog = db.prepare(
    'INSERT INTO logs (id, user_id, room_id, action, detail, at, tone) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )

  db.transaction(() => {
    insertRoom.run(
      DEMO_TEAM_ROOM.id,
      DEMO_TEAM_ROOM.title,
      DEMO_TEAM_ROOM.description,
      DEMO_TEAM_ROOM.code,
      DEMO_TEAM_ROOM.tone,
      addDays(DEMO_TEAM_ROOM.deadlineOffset),
      DEMO_TEAM_ROOM.ownerId,
      new Date(now - 7 * DAY).toISOString(),
    )
    for (const memberId of DEMO_TEAM_ROOM.memberIds) {
      insertRoomMember.run(DEMO_TEAM_ROOM.id, memberId)
    }

    DEMO_TEAM_ROOM.tasks.forEach((task, index) => {
      const taskId = `demo-team-task-${index + 1}`
      insertTask.run(
        taskId,
        DEMO_TEAM_ROOM.id,
        task.title,
        task.description ?? null,
        task.category,
        task.priority,
        JSON.stringify(task.assignees),
        addDays(task.dueOffset),
        task.points,
        task.status,
        task.status === 'done'
          ? new Date(now - (task.completedDaysAgo ?? 0) * DAY).toISOString()
          : null,
        new Date(now - 6 * DAY).toISOString(),
      )

      if (task.submission) {
        insertFile.run(
          walkthroughId,
          'registration-validation-notes.txt',
          'text/plain',
          Buffer.byteLength(DEMO_TEAM_BRIEF),
          'ihsan',
          DEMO_TEAM_ROOM.id,
          new Date(now - 2 * DAY).toISOString(),
        )
        insertSubmission.run(
          'demo-team-sub-1',
          taskId,
          'ihsan',
          walkthroughId,
          new Date(now - 2 * DAY).toISOString(),
        )
      }
    })

    insertLog.run(
      'demo-team-log-1',
      'rafael',
      DEMO_TEAM_ROOM.id,
      'Created Campus Event App',
      'Kicked off a four-person project with Yosua, Axel and Ihsan.',
      new Date(now - 7 * DAY).toISOString(),
      'comment',
    )
    insertLog.run(
      'demo-team-log-2',
      'rafael',
      DEMO_TEAM_ROOM.id,
      'Planned the first sprint',
      'Split research, design and build work across the team.',
      new Date(now - 6 * DAY).toISOString(),
      'progress',
    )

    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('demo-team-seeded', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run()
  })()

  await bumpVersion()
}

export async function seedIfEmpty() {
  const existing = db.prepare('SELECT COUNT(*) AS count FROM members').get() as { count: number }
  if (existing.count > 0) return

  const walkthroughPath = join(UPLOAD_DIR, 'file-walkthrough')
  writeFileSync(walkthroughPath, WALKTHROUGH_SVG)

  const insertMember = db.prepare(
    'INSERT INTO members (id, name, initials, color, role) VALUES (?, ?, ?, ?, ?)',
  )
  const insertAccount = db.prepare(
    'INSERT INTO accounts (id, member_id, email, username, password_hash, salt) VALUES (?, ?, ?, ?, ?, ?)',
  )
  const insertRoom = db.prepare(
    'INSERT INTO rooms (id, title, description, code, tone, deadline, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const insertRoomMember = db.prepare(
    'INSERT INTO room_members (room_id, member_id) VALUES (?, ?)',
  )
  const insertTask = db.prepare(
    `INSERT INTO tasks (id, room_id, title, description, category, priority, assignees, due, points, status, completed_at, created_at, attachment_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  )
  const insertFile = db.prepare(
    'INSERT INTO files (id, name, type, size, owner_id, room_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
  const insertSubmission = db.prepare(
    'INSERT INTO submissions (id, task_id, member_id, file_id, at) VALUES (?, ?, ?, ?, ?)',
  )
  const insertLog = db.prepare(
    'INSERT INTO logs (id, user_id, room_id, action, detail, at, tone) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )

  const now = Date.now()

  db.transaction(() => {
    for (const member of MEMBERS) {
      insertMember.run(member.id, member.name, member.initials, member.color, member.role)
    }

    for (const [memberId, email, username] of [
      ['rafael', DEMO_EMAIL, DEMO_USERNAME],
      ['yosua', 'yosua@university.edu', 'yosua'],
    ] as const) {
      const { salt, hash } = hashPassword(DEMO_PASSWORD)
      insertAccount.run(`acc-${memberId}`, memberId, email, username, hash, salt)
    }

    let taskCounter = 0
    for (const room of ROOMS) {
      insertRoom.run(
        room.id,
        room.title,
        room.description,
        room.code,
        room.tone,
        addDays(room.deadlineOffset),
        room.ownerId,
        new Date(now - 25 * DAY).toISOString(),
      )
      for (const memberId of room.memberIds) insertRoomMember.run(room.id, memberId)

      for (const task of room.tasks) {
        taskCounter += 1
        const taskId = `seed-task-${taskCounter}`
        insertTask.run(
          taskId,
          room.id,
          task.title,
          task.description ?? null,
          task.category,
          task.priority,
          JSON.stringify(task.assignees),
          addDays(task.dueOffset),
          task.points,
          task.status,
          task.status === 'done' && task.completedDaysAgo !== undefined
            ? new Date(now - task.completedDaysAgo * DAY).toISOString()
            : null,
          new Date(now - 20 * DAY).toISOString(),
        )

        if (task.submission) {
          insertFile.run(
            'file-walkthrough',
            'prototype-walkthrough.svg',
            'image/svg+xml',
            Buffer.byteLength(WALKTHROUGH_SVG),
            'yosua',
            room.id,
            new Date(now - 2 * DAY).toISOString(),
          )
          insertSubmission.run(
            'seed-sub-1',
            taskId,
            'yosua',
            'file-walkthrough',
            new Date(now - 2 * DAY).toISOString(),
          )
        }
      }
    }

    const logs = [
      ['Completed Research methodology', 'Moved the task to Done in Software Engineering Final Report.', new Date(now - 3 * 3_600_000), 'done'],
      ['Started usability test planning', 'Moved Prepare usability test plan into the active work queue.', new Date(now - 26 * 3_600_000), 'progress'],
      ['Completed Project scope & objectives', 'Submitted the final scope notes for team review.', new Date(now - 2 * DAY), 'done'],
      ['Added a project note', 'Shared interview follow-up points with the team.', new Date(now - 3 * DAY), 'comment'],
    ] as const

    logs.forEach(([action, detail, at, tone], index) => {
      insertLog.run(
        `seed-log-${index + 1}`,
        'rafael',
        'room-se',
        action,
        detail,
        at.toISOString(),
        tone,
      )
    })
  })()

  await bumpVersion()
}
