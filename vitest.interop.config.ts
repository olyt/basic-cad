import { defineConfig } from 'vitest/config'

// Kept apart from `npm test`: each case runs the Python DXF checker.
export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/interop/**/*.interop.ts'],
        testTimeout: 60_000,
    },
})
