import vue from '@vitejs/plugin-vue'
import { configDefaults, defineConfig } from 'vitest/config'

const uiTests = 'src/ui/**/*.test.ts'

export default defineConfig({
    plugins: [vue()],
    test: {
        environment: 'node',
        clearMocks: true,
        projects: [
            {
                extends: true,
                test: {
                    name: 'node',
                    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
                    exclude: [...configDefaults.exclude, uiTests],
                },
            },
            {
                extends: true,
                test: {
                    name: 'ui',
                    include: [uiTests],
                    environment: './tests/vue-client-environment.mjs',
                },
            },
        ],
    },
})
