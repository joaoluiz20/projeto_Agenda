import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/db/global-setup.ts'],
    testTimeout: 30000,
    hookTimeout: 180000,
    pool: 'forks',
    maxWorkers: 1
  }
});
