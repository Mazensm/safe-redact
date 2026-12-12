import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  use: {
    baseURL: 'http://localhost:4173/safe-redact/',
    acceptDownloads: true,
    // Optional override for machines with a preinstalled Chromium.
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: 'GITHUB_PAGES=1 npm run build && GITHUB_PAGES=1 npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/safe-redact/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
