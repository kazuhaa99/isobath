import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 5,
  timeout: 25_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
});
