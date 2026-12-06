import { defineConfig, devices } from '@playwright/test'

const DEV_SERVER = 'http://127.0.0.1:5173'

export default defineConfig({
    testDir: 'tests/e2e',
    testMatch: '**/*.e2e.ts',
    use: { baseURL: DEV_SERVER },
    projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
    // The test hook exists only in development builds.
    webServer: {
        command: 'npm run dev -- --port 5173 --strictPort',
        url: DEV_SERVER,
        reuseExistingServer: !process.env.CI,
    },
})
