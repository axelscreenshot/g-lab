import { expect, test } from '@playwright/test'

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.getByLabel('Email or username').fill('rafaelyosifian@university.edu')
  await page.locator('input[type="password"]').fill('glab1234')
  await page.getByRole('button', { name: 'Sign in to G-Lab' }).click()
  await expect(page.getByRole('heading', { name: 'Group Labs' })).toBeVisible()
}

test('leader signs in, opens a room and finds work on the board', async ({ page }) => {
  await signIn(page)

  await page.getByText('Software Engineering Final Report').first().click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Task Board' })).toBeVisible()

  // Regression guard for the 14-task board: search narrows the columns.
  await page.getByPlaceholder('Search tasks or people').fill('walkthrough')
  await page.getByRole('button', { name: /^Waiting for approval/ }).click()
  await expect(page.getByText('Prototype walkthrough recording').first()).toBeVisible()
  await expect(page.getByText('1 of 14 tasks')).toBeVisible()

  await page.getByText('Prototype walkthrough recording').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Submitted for approval')).toBeVisible()

  // Escape closes the dialog and focus returns to the page.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('add task dialog only offers manual task creation', async ({ page }) => {
  await signIn(page)
  await page.getByText('Software Engineering Final Report').first().click()
  await page.getByRole('button', { name: 'Add task' }).click()

  const dialog = page.getByRole('dialog', { name: 'Add a new to-do' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('AI task ideas')).toHaveCount(0)
  await dialog.getByLabel('To-do title').fill('Manual-only regression task')
  await dialog.getByRole('button', { name: 'Add to board' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Manual-only regression task' }).first()).toBeVisible()
})

test('AI split can display a proposal from an older single-assignee API', async ({ page }) => {
  let addedAssignees: string[] | null = null
  await page.route('**/api/rooms/room-se/ai/split', (route) =>
    route.fulfill({
      json: {
        ok: true,
        model: 'test-model',
        tasks: [
          {
            title: 'Legacy AI proposal',
            description: 'A task from the previous API response shape.',
            category: 'CODE',
            priority: 'med',
            points: 2,
            assigneeId: 'rafael',
            due: '2026-12-10',
          },
        ],
      },
    }),
  )
  await page.route('**/api/rooms/room-se/tasks', async (route) => {
    const body = route.request().postDataJSON() as { assignees?: string[] }
    addedAssignees = body.assignees ?? []
    await route.fulfill({ json: { ok: true } })
  })

  await signIn(page)
  await page.getByText('Software Engineering Final Report').first().click()
  await page.getByRole('button', { name: /AI Split Tasks/ }).click()
  await page.getByRole('button', { name: 'Generate with Gemini' }).click()

  await expect(page.getByRole('dialog', { name: 'AI-Assisted Task Split' })).toBeVisible()
  await expect(page.getByText('Legacy AI proposal')).toBeVisible()
  const assignYosua = page.getByRole('button', {
    name: 'Assign Yosua to Legacy AI proposal',
  })
  await assignYosua.click()
  await expect(assignYosua).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Add 1 task to board' }).click()
  await expect.poll(() => addedAssignees).toEqual(['rafael', 'yosua'])
})

test('leader can balance the existing To-do workload', async ({ page }) => {
  const updatedTaskIds: string[] = []
  await page.route('**/api/tasks/*', async (route) => {
    if (route.request().method() !== 'PATCH') {
      await route.continue()
      return
    }
    updatedTaskIds.push(route.request().url().split('/').pop() ?? '')
    await route.fulfill({ json: { ok: true, message: 'Task updated' } })
  })

  await signIn(page)
  const createdTasks = await page.evaluate(async () => {
    for (let index = 0; index < 4; index += 1) {
      const response = await fetch('/api/rooms/room-se/tasks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: `Balance fixture ${index}`,
          category: 'DOCS',
          priority: 'med',
          points: 2,
          due: '2026-12-10',
          assignees: ['rafael'],
        }),
      })
      if (!response.ok || !(await response.json()).ok) return false
    }
    return true
  })
  expect(createdTasks).toBe(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Group Labs' })).toBeVisible()
  await page.getByText('Software Engineering Final Report').first().click()
  await page.getByRole('button', { name: /AI Split Tasks/ }).click()
  await page.getByRole('button', { name: 'Balance existing workload' }).click()

  const confirmation = page.getByRole('dialog', { name: 'Balance existing workload?' })
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Balance tasks' }).click()

  await expect.poll(() => updatedTaskIds.length).toBeGreaterThan(0)
  await expect(page.getByText(/Balanced assignments for \d+ To-do tasks/)).toBeVisible()
})

test('a member can comment and the board updates', async ({ page }) => {
  await signIn(page)
  await page.getByText('Software Engineering Final Report').first().click()
  await page.getByPlaceholder('Search tasks or people').fill('database schema')
  await page.getByText('Draft database schema').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()

  const comment = 'Smoke test comment'
  await page.getByPlaceholder('Ask a question or add context…').fill(comment)
  await page.getByRole('button', { name: 'Comment' }).click()
  await expect(page.getByText(comment)).toBeVisible()
})

test('leader drags a card into another column', async ({ page }) => {
  await signIn(page)
  await page.getByText('Software Engineering Final Report').first().click()

  const card = page
    .locator('article[aria-label="Open details for Draft database schema"]:visible')
    .first()
  const progressTab = page.getByRole('button', { name: /^In progress/ })

  await card.dragTo(progressTab)
  await expect(page.getByText('Moved Draft database schema to In progress')).toBeVisible()
})

test('leader exports, imports and resets the room data', async ({ page }) => {
  await signIn(page)
  await page.getByText('Software Engineering Final Report').first().click()
  await page.getByRole('button', { name: 'Data', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'Data & backup' })
  await expect(dialog).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download JSON' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toContain('backup.json')

  const backup = {
    format: 'glab-room',
    version: 1,
    exportedAt: new Date().toISOString(),
    room: { title: 'Software Engineering Final Report', description: '', deadline: '2026-12-31' },
    tasks: [
      {
        title: 'E2E imported task',
        category: 'DOCS',
        priority: 'high',
        points: 2,
        due: '2026-12-18',
        status: 'todo',
        assignees: ['Rafael'],
      },
    ],
  }
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(dialog.getByText('1 task imported.')).toBeVisible()

  await dialog.getByRole('button', { name: 'Reset room data' }).click()
  const confirm = page.getByRole('dialog', { name: 'Reset this room?' })
  await confirm.getByRole('button', { name: 'Reset room' }).click()
  await expect(dialog.getByText('Room data cleared.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText('0 of 0 tasks')).toBeVisible()
})
