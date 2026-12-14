import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: './tests/e2e', timeout: 45000, workers: 1, expect: { timeout: 10000 },
    use: { baseURL: 'http://127.0.0.1:5189', viewport: { width: 1440, height: 1000 }, channel: 'msedge', screenshot: 'only-on-failure' },
    webServer: { command: 'npm.cmd run dev -- --port 5189 --strictPort --bypass-lock', url: 'http://127.0.0.1:5189', reuseExistingServer: !process.env.CI, timeout: 30000 },
});
