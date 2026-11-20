import { defineConfig, devices } from '@playwright/test';
import config from '../config.json';

const env = (process.env.TEST_ENV as keyof typeof config.environments) || config.activeEnvironment;
const baseURL = process.env.BASE_URL || config.environments[env].baseUrl;

// Kept separate from ./tests so `npm test` never spends LLM quota; run it with `npm run test:ai`.
export default defineConfig({
  testDir: './grounding-hallucination',
  workers: 1,
  fullyParallel: false,
  timeout: 5 * 60_000,
  reporter: [
    ['list'],
    ['html', { outputFolder: '../reports/ai-eval-html', open: 'never' }],
    ['json', { outputFile: '../reports/ai-eval.json' }],
  ],
  outputDir: '../reports/ai-eval-artifacts',
  use: { baseURL },
  projects: [{ name: 'ai-eval', use: { ...devices['Desktop Chrome'] } }],
});
