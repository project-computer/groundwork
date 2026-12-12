import { defineConfig, devices } from '@playwright/test'

// Offline end-to-end: runs against the production build (vite preview), not the
// dev server, because the service worker only exists in a build. The scenario
// is the user's: visit once, lose the network, reopen the app.
export default defineConfig({
  testDir: './e2e/pwa',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'pnpm build && pnpm exec vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
