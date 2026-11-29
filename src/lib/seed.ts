import type { AppState, Category, Member, Priority, Room, Status, Task, Tone } from '../types'
import { addDays } from './date'

export const DEMO_EMAIL = 'rafaelyosifian@university.edu'
export const DEMO_USERNAME = 'rafael'
export const DEMO_PASSWORD = 'glab1234'

const members: Member[] = [
  { id: 'rafael', name: 'Rafael', initials: 'RF', color: 'bg-teal-600', role: 'Project Lead' },
  { id: 'yosua', name: 'Yosua', initials: 'YS', color: 'bg-sky-500', role: 'Visual Design' },
  { id: 'axel', name: 'Axel', initials: 'AX', color: 'bg-emerald-500', role: 'Research' },
  { id: 'ihsan', name: 'Ihsan', initials: 'IH', color: 'bg-amber-500', role: 'Development' },
  { id: 'kirana', name: 'Kirana', initials: 'KR', color: 'bg-rose-500', role: 'Documentation' },
  { id: 'bagas', name: 'Bagas', initials: 'BG', color: 'bg-violet-500', role: 'Quality Assurance' },
  { id: 'nadia', name: 'Nadia', initials: 'ND', color: 'bg-indigo-500', role: 'Backend' },
]

let taskCounter = 0

function task(
  title: string,
  category: Category,
  priority: Priority,
  assignee: string,
  dueOffset: number,
  points: number,
  status: Status,
  description?: string,
  completedDaysAgo?: number,
): Task {
  taskCounter += 1
  return {
    id: `seed-task-${taskCounter}`,
    title,
    description,
    category,
    priority,
    assignees: [assignee],
    due: addDays(dueOffset),
    points,
    status,
    completedAt:
      status === 'done' && completedDaysAgo !== undefined
        ? new Date(Date.now() - completedDaysAgo * 86_400_000).toISOString()
        : undefined,
    createdAt: new Date(Date.now() - 20 * 86_400_000).toISOString(),
  }
}

function room(
  id: string,
  title: string,
  description: string,
  code: string,
  tone: Tone,
  deadlineOffset: number,
  ownerId: string,
  memberIds: string[],
  tasks: Task[],
): Room {
  return {
    id,
    title,
    description,
    code,
    tone,
    deadline: addDays(deadlineOffset),
    ownerId,
    memberIds,
    tasks,
    createdAt: new Date(Date.now() - 25 * 86_400_000).toISOString(),
  }
}

export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(`glab:${password}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function buildSeedState(): Promise<AppState> {
  taskCounter = 0

  const seReport = room(
    'room-se',
    'Software Engineering Final Report',
    'Complete and submit the team’s final software engineering report.',
    'GLAB-8X92',
    'teal',
    3,
    'rafael',
    ['rafael', 'yosua', 'axel', 'ihsan'],
    [
      task('Define system requirements', 'DOCS', 'high', 'axel', -4, 3, 'todo'),
      task('Draft database schema', 'CODE', 'med', 'ihsan', 1, 4, 'todo'),
      task('Prepare usability test plan', 'DESIGN', 'low', 'rafael', 3, 2, 'todo'),
      task('Build presentation deck', 'SLIDES', 'med', 'yosua', 2, 3, 'todo'),
      task('Implement dashboard prototype', 'CODE', 'med', 'ihsan', 2, 5, 'progress'),
      task('Analyze survey responses', 'DOCS', 'low', 'axel', 4, 4, 'progress'),
      task('Write evaluation chapter', 'DOCS', 'low', 'yosua', 5, 3, 'progress'),
      task('Literature review', 'DOCS', 'low', 'axel', -17, 3, 'done', undefined, 12),
      task('Project scope & objectives', 'DOCS', 'low', 'rafael', -16, 2, 'done', undefined, 0),
      task('Initial wireframes', 'DESIGN', 'low', 'yosua', -14, 3, 'done', undefined, 9),
      task('Repository setup', 'CODE', 'low', 'ihsan', -18, 1, 'done', undefined, 15),
      task('Interview synthesis', 'DOCS', 'low', 'yosua', -12, 2, 'done', undefined, 6),
      task('Research methodology', 'DOCS', 'low', 'rafael', -10, 2, 'done', undefined, 0),
    ],
  )

  const hci = room(
    'room-hci',
    'Human Computer Interaction',
    'Design and evaluate a user-centered campus experience.',
    'GLAB-4KD1',
    'emerald',
    6,
    'yosua',
    ['rafael', 'yosua', 'axel', 'ihsan'],
    [
      task('Recruit interview participants', 'DOCS', 'high', 'axel', -6, 3, 'done', undefined, 8),
      task('Usability test script', 'DOCS', 'low', 'rafael', -3, 2, 'done', undefined, 3),
      task('Persona development', 'DESIGN', 'med', 'yosua', -5, 3, 'done', undefined, 7),
      task('Journey mapping', 'DESIGN', 'med', 'yosua', -4, 4, 'done', undefined, 5),
      task('Prototype usability test', 'DESIGN', 'high', 'rafael', -1, 4, 'done', undefined, 0),
      task('Accessibility audit', 'CODE', 'med', 'ihsan', 4, 3, 'todo'),
      task('Design system tokens', 'DESIGN', 'low', 'yosua', 6, 2, 'todo'),
      task('Heuristic evaluation', 'DOCS', 'med', 'axel', 3, 3, 'done', undefined, 2),
    ],
  )

  const dataMining = room(
    'room-dm',
    'Data Mining Case Study',
    'Analyze student performance data using predictive models.',
    'GLAB-7QW3',
    'amber',
    10,
    'axel',
    ['rafael', 'axel', 'ihsan', 'kirana', 'nadia'],
    [
      task('Dataset cleaning', 'CODE', 'high', 'ihsan', -8, 3, 'done', undefined, 6),
      task('Feature selection', 'CODE', 'med', 'axel', -2, 4, 'done', undefined, 4),
      task('Model training', 'CODE', 'high', 'nadia', 3, 5, 'progress'),
      task('Cross-validation', 'CODE', 'med', 'nadia', 5, 3, 'todo'),
      task('Cluster analysis', 'DOCS', 'low', 'kirana', 7, 3, 'todo'),
      task('Visualization dashboard', 'DESIGN', 'med', 'axel', 8, 4, 'todo'),
      task('Final case study writeup', 'DOCS', 'low', 'rafael', 10, 2, 'todo'),
    ],
  )

  const seFinal = room(
    'room-se-final',
    'Software Engineering Final',
    'Build the final architecture proposal and technical documentation.',
    'GLAB-2NPL',
    'sky',
    14,
    'ihsan',
    ['rafael', 'yosua', 'axel', 'ihsan', 'bagas', 'nadia'],
    [
      task('Architecture proposal', 'DOCS', 'high', 'rafael', 2, 5, 'progress'),
      task('API contract draft', 'DOCS', 'med', 'nadia', 4, 3, 'progress'),
      task('Sequence diagrams', 'DESIGN', 'low', 'yosua', 6, 2, 'todo'),
      task('Technical documentation', 'DOCS', 'med', 'kirana', 8, 4, 'todo'),
      task('Deployment checklist', 'CODE', 'med', 'bagas', 9, 3, 'todo'),
      task('Threat model review', 'DOCS', 'low', 'axel', 11, 2, 'done', undefined, 2),
      task('Unit test coverage', 'CODE', 'med', 'bagas', -1, 3, 'done', undefined, 3),
      task('Frontend prototype', 'CODE', 'high', 'ihsan', -3, 5, 'done', undefined, 10),
      task('Database migration plan', 'CODE', 'low', 'nadia', -4, 2, 'done', undefined, 8),
      task('Initial requirements', 'DOCS', 'low', 'rafael', -12, 2, 'done', undefined, 13),
      task('Risk register', 'DOCS', 'low', 'axel', -9, 2, 'done', undefined, 11),
      task('Design review notes', 'DESIGN', 'low', 'yosua', -6, 1, 'done', undefined, 5),
    ],
  )

  const now = Date.now()

  return {
    members,
    accounts: [
      {
        id: 'acc-rafael',
        memberId: 'rafael',
        email: DEMO_EMAIL,
        username: DEMO_USERNAME,
        passwordHash: await hashPassword(DEMO_PASSWORD),
      },
      {
        id: 'acc-yosua',
        memberId: 'yosua',
        email: 'yosua@university.edu',
        username: 'yosua',
        passwordHash: await hashPassword(DEMO_PASSWORD),
      },
    ],
    rooms: [seReport, hci, dataMining, seFinal],
    logs: [
      {
        id: 'seed-log-1',
        userId: 'rafael',
        roomId: 'room-se',
        action: 'Completed Research methodology',
        detail: 'Moved the task to Done in Software Engineering Final Report.',
        at: new Date(now - 3 * 3600_000).toISOString(),
        tone: 'done',
      },
      {
        id: 'seed-log-2',
        userId: 'rafael',
        roomId: 'room-se',
        action: 'Started usability test planning',
        detail: 'Moved Prepare usability test plan into the active work queue.',
        at: new Date(now - 26 * 3600_000).toISOString(),
        tone: 'progress',
      },
      {
        id: 'seed-log-3',
        userId: 'rafael',
        roomId: 'room-se',
        action: 'Completed Project scope & objectives',
        detail: 'Submitted the final scope notes for team review.',
        at: new Date(now - 2 * 86_400_000).toISOString(),
        tone: 'done',
      },
      {
        id: 'seed-log-4',
        userId: 'rafael',
        roomId: 'room-se',
        action: 'Added a project note',
        detail: 'Shared interview follow-up points with the team.',
        at: new Date(now - 3 * 86_400_000).toISOString(),
        tone: 'comment',
      },
    ],
    sessionUserId: null,
  }
}
