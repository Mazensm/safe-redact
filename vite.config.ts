import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Served from https://mazensm.github.io/safe-redact/
  base: process.env.GITHUB_PAGES ? '/safe-redact/' : '/',
  build: { target: 'es2022' },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
})
