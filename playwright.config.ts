import { defineConfig, devices } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const webPort = Number(process.env.GLAB_WEB_PORT ?? 5184)
const apiPort = Number(process.env.GLAB_API_PORT ?? 5185)
const e2eDataDir = join(tmpdir(), `glab-e2e-${process.pid}-${Date.now()}`)

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'bun run dev',
    url: `http://127.0.0.1:${webPort}`,
    reuseExistingServer: false,
    timeout: 90_000,
    env: {
      ...process.env,
      GLAB_DATA_DIR: e2eDataDir,
      GLAB_WEB_PORT: String(webPort),
      GLAB_API_PORT: String(apiPort),
    },
  },
})
