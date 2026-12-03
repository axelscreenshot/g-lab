import { expect, test, type Page } from '@playwright/test'

async function signIn(page: Page) {
  await page.goto('/')
  await page.getByLabel('Email or username').fill('rafaelyosifian@university.edu')
  await page.locator('input[type="password"]').fill('glab1234')
  await page.getByRole('button', { name: 'Sign in to G-Lab' }).click()
  await expect(page.getByRole('heading', { name: 'Group Labs' })).toBeVisible()
}

test('chat opens from the conversation list, supports a DM and sends images and videos', async ({ page }) => {
  await signIn(page)
  const openChat = page.getByRole('button', { name: 'Open chat' })
  await expect(openChat).toHaveCSS('border-radius', '50%')
  await expect(openChat).toHaveText('')
  await openChat.click()

  const panel = page.locator('#team-chat-panel')
  await expect(panel).toBeVisible()
  await expect(panel.getByText('Chats', { exact: true })).toBeVisible()
  await expect(panel.getByText('Groups', { exact: true })).toBeVisible()
  await expect(panel.getByText('Direct messages', { exact: true })).toBeVisible()

  await panel.getByRole('button', { name: /Human Computer Interaction/ }).first().click()
  const groupComposer = panel.getByPlaceholder('Message Human Computer Interaction…')
  await groupComposer.fill('Group chat e2e')
  await panel.getByRole('button', { name: 'Send message' }).click()
  await expect(panel.getByText('Group chat e2e')).toBeVisible()

  await panel.getByRole('button', { name: 'Back to chats' }).click()
  await panel.getByRole('button', { name: /Yosua/ }).first().click()
  const dmComposer = panel.getByPlaceholder('Message Yosua…')
  await dmComposer.fill('DM e2e')
  await panel.getByRole('button', { name: 'Send message' }).click()
  await expect(panel.getByText('DM e2e')).toBeVisible()

  await panel.locator('input[type="file"]').setInputFiles({
    name: 'chat-test.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fake image'),
  })
  await expect(panel.getByText('Photo ready to send')).toBeVisible()
  await panel.getByRole('button', { name: 'Send message' }).click()
  await expect(panel.getByRole('img', { name: 'chat-test.png' })).toBeVisible()

  await panel.locator('input[type="file"]').setInputFiles({
    name: 'chat-test.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('fake video'),
  })
  await expect(panel.getByText('Video ready to send')).toBeVisible()
  await panel.getByRole('button', { name: 'Send message' }).click()
  await expect(panel.locator('video')).toBeVisible()
})
