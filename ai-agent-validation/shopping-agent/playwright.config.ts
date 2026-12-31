import { defineConfig } from '@playwright/test';

// These tests empty the shared cart, so they default to the local app and never to the deployed one.
const baseURL = process.env.BASE_URL || 'http://localhost:3000';

// Kept separate from ./tests so `npm test` never runs them; run with `npm run test:agent`.
export default defineConfig({
  testDir: '.',
  workers: 1,
  timeout: 5 * 60_000,
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../reports/ai-eval-agent-html', open: 'never' }],
  ],
  outputDir: '../../reports/ai-eval-agent-artifacts',
  use: { baseURL },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        cwd: '../../platform',
        url: `${baseURL}/api/cart`,
        reuseExistingServer: true,
        timeout: 2 * 60_000,
      },
});
