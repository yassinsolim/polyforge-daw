import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths work at a domain root and under /polyforge-daw/ on Pages.
  base: './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: { include: ['src/__tests__/**/*.test.ts'], testTimeout: 30_000 },
});
