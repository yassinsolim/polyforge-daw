import { defineConfig } from '@playwright/test';

// BASE_URL tests a deployed copy. GPU=1 uses the real graphics card; otherwise Chromium renders in software, as in CI.
const remote = process.env.BASE_URL;
const gpu = process.env.GPU === '1';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: remote ?? 'http://localhost:4180/',
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      args: gpu
        ? ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  // Tests the files that ship, so build first.
  webServer: remote ? undefined : { command: 'npx vite preview --port 4180 --strictPort', port: 4180, reuseExistingServer: false },
});
