import { expect, test, type Page } from '@playwright/test'

const LEADER = 'rafaelyosifian@university.edu'
const MEMBER = 'yosua@university.edu'
const PASSWORD = 'glab1234'

async function signIn(page: Page, identifier: string) {
  await page.goto('/')
  await page.getByLabel('Email or username').fill(identifier)
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in to G-Lab' }).click()
  await expect(page.getByRole('heading', { name: 'Group Labs' })).toBeVisible()
}

test('closing a member tab marks them offline before the presence TTL', async ({ browser }) => {
  const leaderContext = await browser.newContext()
  const memberContext = await browser.newContext()

  try {
    const leader = await leaderContext.newPage()
    const member = await memberContext.newPage()

    await signIn(leader, LEADER)
    await leader.getByRole('button', { name: 'Human Computer Interaction' }).first().click()
    await expect(leader.getByRole('heading', { name: 'Human Computer Interaction' })).toBeVisible()
    await leader.getByRole('button', { name: /^Members:/ }).click()

    const participants = leader.getByRole('dialog', { name: 'Project participants' })
    await expect(participants).toBeVisible()

    await signIn(member, MEMBER)
    const yosua = participants.getByRole('listitem').filter({ hasText: 'Yosua' })
    await expect(yosua.getByText('Active')).toBeVisible({ timeout: 8_000 })

    // A second tab in the same browser session keeps Yosua online when the first closes.
    const secondTab = await memberContext.newPage()
    await secondTab.goto('/')
    await expect(secondTab.getByRole('heading', { name: 'Group Labs' })).toBeVisible()

    await member.close()
    await expect.poll(() => member.isClosed()).toBe(true)
    await expect(yosua.getByText('Active')).toBeVisible()

    const closedAt = Date.now()
    await secondTab.close()
    await expect.poll(() => secondTab.isClosed()).toBe(true)

    // The TTL is 30s, so this must be driven by the real tab-close leave path.
    await expect(yosua.getByText('Offline')).toBeVisible({ timeout: 8_000 })
    expect(Date.now() - closedAt).toBeLessThan(10_000)
  } finally {
    await leaderContext.close()
    await memberContext.close()
  }
})
