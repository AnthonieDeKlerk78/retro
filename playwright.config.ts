import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  use: { baseURL: 'http://127.0.0.1:5184', channel: 'chrome' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5184 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:5184',
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_KEY: '' },
  },
})
