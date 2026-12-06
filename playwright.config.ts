import { defineConfig, devices } from '@playwright/test'

const DEV_PORT = 5173
const DEV_SERVER = `http://127.0.0.1:${DEV_PORT}`
const PAGES_PORT = 4174
// Stands in for the repository's path on GitHub Pages.
const PAGES_PATH = '/basic-cad/'
const PAGES_SITE = `http://127.0.0.1:${PAGES_PORT}${PAGES_PATH}`
const PAGES_TEST = 'pages.e2e.ts'

export default defineConfig({
    testDir: 'tests/e2e',
    testMatch: '**/*.e2e.ts',
    projects: [
        {
            name: 'dev',
            testIgnore: PAGES_TEST,
            use: { ...devices['Desktop Chrome'], baseURL: DEV_SERVER },
        },
        {
            name: 'pages',
            testMatch: PAGES_TEST,
            use: { ...devices['Desktop Chrome'], baseURL: PAGES_SITE },
        },
    ],
    webServer: [
        // The test hook exists only in development builds.
        {
            command: `npm run dev -- --port ${DEV_PORT} --strictPort`,
            url: DEV_SERVER,
            reuseExistingServer: !process.env.CI,
        },
        {
            command: `npx vite build && npm run preview -- --port ${PAGES_PORT} --strictPort --base ${PAGES_PATH}`,
            url: PAGES_SITE,
        },
    ],
})
