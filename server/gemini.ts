import { setDefaultResultOrder } from 'node:dns'
import { GoogleGenAI } from '@google/genai'
import type { AiTaskProposal, Category, Priority } from '../src/types'

// The local network resolves Google endpoints to IPv6 first, but this machine
// has no usable IPv6 route. Prefer IPv4 for the server-side Gemini request.
setDefaultResultOrder('ipv4first')

const DEFAULT_MODEL = 'gemini-3.5-flash-lite'
const CATEGORIES: Category[] = ['DOCS', 'CODE', 'DESIGN', 'SLIDES', 'OTHER']
const PRIORITIES: Priority[] = ['high', 'med', 'low']
const REQUEST_TIMEOUT_MS = 45_000
const DAY = 86_400_000

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Short, concrete task title of at most 90 characters.',
          },
          description: {
            type: 'string',
            description: 'One or two sentences describing the expected output.',
          },
          category: {
            type: 'string',
            enum: CATEGORIES,
            description: 'The work category.',
          },
          priority: {
            type: 'string',
            enum: PRIORITIES,
            description: 'One of high, med or low.',
          },
          points: {
            type: 'integer',
            minimum: 1,
            maximum: 10,
            description: 'Estimated effort from 1 to 10.',
          },
          assigneeIds: {
            type: 'array',
            items: {
              type: 'string',
              description: 'An exact member id from the prompt.',
            },
            description:
              'One or more exact member ids. Use multiple ids when the task genuinely requires collaboration.',
          },
          due: {
            type: 'string',
            description: 'Due date in YYYY-MM-DD format, between today and the project deadline.',
          },
        },
        required: ['title', 'description', 'category', 'priority', 'points', 'assigneeIds', 'due'],
      },
    },
  },
  required: ['tasks'],
}

export interface PlannedMember {
  id: string
  name: string
  role: string
}

export interface PlannedTaskContext {
  title: string
  status: string
  assignees: string[]
}

export interface SplitSourceTask {
  title: string
  description: string
  category: string
  priority: string
  points: number
}

export interface TaskPlanInput {
  roomTitle: string
  roomDescription: string
  deadline: string
  today: string
  ownerId: string
  members: PlannedMember[]
  existingTasks: PlannedTaskContext[]
  notes: string
  count: number
  /** Set when the plan must break one existing task into smaller steps. */
  sourceTask?: SplitSourceTask
}

export class GeminiPlanError extends Error {
  status: number

  constructor(message: string, status = 502) {
    super(message)
    this.name = 'GeminiPlanError'
    this.status = status
  }
}

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim())
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL
}

function isoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function addDays(days: number): string {
  return isoDate(new Date(Date.now() + days * DAY))
}

function safeDue(value: unknown, today: string, deadline: string): string {
  let due = typeof value === 'string' && isIsoDate(value) ? value : addDays(7)
  if (isIsoDate(deadline)) {
    if (due < today) due = today <= deadline ? today : deadline
    if (due > deadline) due = deadline
  }
  return due
}

function buildPrompt(input: TaskPlanInput): string {
  const memberLines = input.members
    .map((member) => `- id ${member.id}: ${member.name} (${member.role})`)
    .join('\n')
  const existingLines =
    input.existingTasks.length > 0
      ? input.existingTasks
          .slice(0, 30)
          .map(
            (task) =>
              `- ${task.title} [${task.status}; ${task.assignees.length ? task.assignees.join(', ') : 'unassigned'}]`,
          )
          .join('\n')
      : '- None yet.'

  const sourceLines = input.sourceTask
    ? [
        '',
        'Existing task to split into smaller steps:',
        `- ${input.sourceTask.title} [${input.sourceTask.category}; ${input.sourceTask.priority} priority; ${input.sourceTask.points} points]`,
        input.sourceTask.description
          ? `  Description: ${input.sourceTask.description}`
          : '  Description: none provided.',
        '',
      ]
    : []

  return [
    'You are an experienced project planner for a small student team.',
    input.sourceTask
      ? `Split the existing task below into ${input.count} smaller, actionable tasks that together complete it.`
      : `Create ${input.count} specific, actionable tasks for the project below.`,
    'Split the work into clear deliverables. Assign one member to independent work and multiple members only when collaboration is genuinely needed.',
    'Do not duplicate any existing task. Avoid vague tasks such as "Work on project" or "Help team".',
    ...sourceLines,
    '',
    `Project title: ${input.roomTitle}`,
    `Project description: ${input.roomDescription || 'No description provided.'}`,
    `Project deadline: ${input.deadline}`,
    `Today: ${input.today}`,
    '',
    'Team members (use these exact ids in assigneeIds):',
    memberLines || '- No members listed.',
    '',
    'Existing tasks (do not repeat these):',
    existingLines,
    '',
    input.notes
      ? `Leader's planning notes:\n${input.notes}`
      : 'No extra planning notes were provided. Use the project description to decide the plan.',
    '',
    'Rules:',
    '- Write all task titles and descriptions in English.',
    '- Category must be one of DOCS, CODE, DESIGN, SLIDES, OTHER.',
    '- Priority must be one of high, med, low.',
    '- Points must be an integer from 1 to 10.',
    '- Spread the work fairly across members based on the task, role and current workload.',
    '- assigneeIds must be an array of exact ids from the team list. Use multiple ids when the task requires shared work; do not assign everyone by default. Return an empty array only if no member fits.',
    '- Due dates must use YYYY-MM-DD and stay between today and the project deadline.',
    ...(input.sourceTask
      ? [
          '- Every returned task must be a distinct smaller step of the task above.',
          '- Never return the original task title as one of the new tasks.',
        ]
      : []),
    '- Return only valid JSON matching the requested schema.',
  ].join('\n')
}

export function normalizeTasks(
  rawTasks: unknown,
  input: TaskPlanInput,
): AiTaskProposal[] {
  if (!Array.isArray(rawTasks)) return []

  const memberIds = new Set(input.members.map((member) => member.id))
  const seen = new Set(
    input.existingTasks.map((task) => task.title.trim().toLowerCase()).filter(Boolean),
  )
  const tasks: AiTaskProposal[] = []

  for (const raw of rawTasks) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 90) : ''
    if (!title) continue

    const key = title.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)

    const category = CATEGORIES.includes(item.category as Category)
      ? (item.category as Category)
      : 'OTHER'
    const priority = PRIORITIES.includes(item.priority as Priority)
      ? (item.priority as Priority)
      : 'med'
    const pointsValue = Number(item.points)
    const points = Number.isFinite(pointsValue)
      ? Math.min(10, Math.max(1, Math.round(pointsValue)))
      : 2
    const rawAssignees = Array.isArray(item.assigneeIds)
      ? item.assigneeIds
      : typeof item.assigneeId === 'string'
        ? [item.assigneeId]
        : []
    const assigneeIds = [
      ...new Set(
        rawAssignees.filter(
          (id): id is string => typeof id === 'string' && memberIds.has(id),
        ),
      ),
    ]
    if (assigneeIds.length === 0 && memberIds.has(input.ownerId)) {
      assigneeIds.push(input.ownerId)
    }
    const description =
      typeof item.description === 'string' ? item.description.trim().slice(0, 300) : ''

    tasks.push({
      title,
      description,
      category,
      priority,
      points,
      assigneeIds,
      due: safeDue(item.due, input.today, input.deadline),
    })

    if (tasks.length >= input.count) break
  }

  return tasks
}

async function requestJson(
  prompt: string,
  schema: Record<string, unknown>,
): Promise<{ model: string; data: unknown }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) {
    throw new GeminiPlanError(
      'Gemini is not configured on the server. Add GEMINI_API_KEY to .env and restart.',
      503,
    )
  }

  const model = geminiModel()
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
  })

  let responseText = ''
  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        temperature: 0.4,
        responseMimeType: 'application/json',
        responseJsonSchema: schema,
        abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS + 5_000),
      },
    })
    responseText = response.text ?? ''
  } catch (error) {
    const status = Number((error as { status?: unknown })?.status)
    if (status === 401 || status === 403) {
      throw new GeminiPlanError(
        'Gemini rejected the API key. Check GEMINI_API_KEY on the server.',
        502,
      )
    }
    if (status === 429) {
      throw new GeminiPlanError('Gemini is rate-limited right now. Try again in a moment.', 429)
    }
    if (status === 503) {
      throw new GeminiPlanError('Gemini is busy right now. Try again in a moment.', 503)
    }
    if (status === 404) {
      throw new GeminiPlanError(
        `The Gemini model "${model}" is unavailable for this API key. Try another model in GEMINI_MODEL.`,
        502,
      )
    }
    if (
      (error as { name?: string })?.name === 'TimeoutError' ||
      (error as { name?: string })?.name === 'AbortError'
    ) {
      throw new GeminiPlanError('Gemini took too long to respond. Try again.', 504)
    }
    throw new GeminiPlanError('Could not reach Gemini right now. Try again in a moment.', 502)
  }

  if (!responseText.trim()) {
    throw new GeminiPlanError('Gemini returned an empty response. Try again.', 502)
  }

  try {
    return { model, data: JSON.parse(responseText) as unknown }
  } catch {
    throw new GeminiPlanError('Gemini returned an unreadable response. Try again.', 502)
  }
}

export async function generateTaskPlan(
  input: TaskPlanInput,
): Promise<{ model: string; tasks: AiTaskProposal[] }> {
  const { model, data } = await requestJson(buildPrompt(input), RESPONSE_SCHEMA)
  const tasks = normalizeTasks((data as { tasks?: unknown })?.tasks, input)
  if (tasks.length === 0) {
    throw new GeminiPlanError(
      'Gemini did not return usable tasks. Try adding a little more project context.',
      502,
    )
  }

  return { model, tasks }
}

/* ------------------------------------------------- removed member handover */

export interface ReassignmentMember {
  id: string
  name: string
  role: string
  /** Points already assigned to this member in the room. */
  workload: number
}

export interface ReassignmentTask {
  id: string
  title: string
  description: string
  category: string
  priority: string
  points: number
}

export interface ReassignmentInput {
  roomTitle: string
  roomDescription: string
  deadline: string
  members: ReassignmentMember[]
  tasks: ReassignmentTask[]
}

export interface TaskAssignment {
  taskId: string
  assigneeIds: string[]
}

const ASSIGNMENT_SCHEMA = {
  type: 'object',
  properties: {
    assignments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          taskId: {
            type: 'string',
            description: 'Exact task id from the prompt.',
          },
          assigneeIds: {
            type: 'array',
            items: {
              type: 'string',
              description: 'An exact remaining member id from the prompt.',
            },
            description:
              'The member or members who take this task. Prefer one member unless the task needs collaboration.',
          },
        },
        required: ['taskId', 'assigneeIds'],
      },
    },
  },
  required: ['assignments'],
}

function buildReassignmentPrompt(input: ReassignmentInput): string {
  const memberLines = input.members
    .map(
      (member) =>
        `- id ${member.id}: ${member.name} (${member.role}); ${member.workload} points already assigned`,
    )
    .join('\n')
  const taskLines = input.tasks
    .map(
      (task) =>
        `- id ${task.id}: ${task.title} [${task.category}; ${task.priority} priority; ${task.points} points] ${task.description ? `— ${task.description}` : ''}`,
    )
    .join('\n')

  return [
    'You are an experienced project planner for a small student team.',
    'One member left the project. Reassign only that member\'s tasks to the remaining team members.',
    '',
    `Project title: ${input.roomTitle}`,
    `Project description: ${input.roomDescription || 'No description provided.'}`,
    `Project deadline: ${input.deadline}`,
    '',
    'Remaining team members (use these exact ids in assigneeIds):',
    memberLines || '- No members left.',
    '',
    'Tasks that need a new owner (use these exact ids in taskId):',
    taskLines,
    '',
    'Rules:',
    '- Return one assignment for every task listed above and never leave a task unassigned.',
    '- Choose the member whose role, skills and current workload fit the task best.',
    '- Keep workloads balanced across members using their points already assigned plus the points you handout.',
    '- Assign a single member unless the task genuinely needs shared work; do not assign everyone.',
    '- Only use ids from the remaining member list and the task list.',
    '- Return only valid JSON matching the requested schema.',
  ].join('\n')
}

/** Least-loaded member, used as the deterministic fallback. */
function leastLoaded(members: ReassignmentMember[]): string | null {
  const sorted = [...members].sort((a, b) => a.workload - b.workload)
  return sorted[0]?.id ?? null
}

export function normalizeAssignments(
  rawAssignments: unknown,
  input: ReassignmentInput,
): TaskAssignment[] {
  const memberIds = new Set(input.members.map((member) => member.id))
  const fallback = leastLoaded(input.members)
  const byTask = new Map<string, string[]>()

  if (Array.isArray(rawAssignments)) {
    for (const raw of rawAssignments) {
      if (!raw || typeof raw !== 'object') continue
      const item = raw as Record<string, unknown>
      const taskId = typeof item.taskId === 'string' ? item.taskId : ''
      if (!taskId || byTask.has(taskId)) continue
      const assigneeIds = Array.isArray(item.assigneeIds)
        ? [
            ...new Set(
              item.assigneeIds.filter(
                (id): id is string => typeof id === 'string' && memberIds.has(id),
              ),
            ),
          ]
        : []
      byTask.set(taskId, assigneeIds)
    }
  }

  // Every task must end up owned by someone; missing or invalid picks fall back
  // to the member with the smallest current workload.
  return input.tasks.map((task) => {
    const chosen = byTask.get(task.id) ?? []
    if (chosen.length > 0) return { taskId: task.id, assigneeIds: chosen }
    return { taskId: task.id, assigneeIds: fallback ? [fallback] : [] }
  })
}

export async function generateReassignmentPlan(
  input: ReassignmentInput,
): Promise<{ model: string; assignments: TaskAssignment[] }> {
  const { model, data } = await requestJson(
    buildReassignmentPrompt(input),
    ASSIGNMENT_SCHEMA,
  )
  const assignments = normalizeAssignments(
    (data as { assignments?: unknown })?.assignments,
    input,
  )
  if (assignments.some((assignment) => assignment.assigneeIds.length === 0)) {
    throw new GeminiPlanError(
      'Gemini did not return a usable handover plan. Try again in a moment.',
      502,
    )
  }
  return { model, assignments }
}
