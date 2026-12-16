import vue from '@vitejs/plugin-vue'
import { configDefaults, defineConfig } from 'vitest/config'

const uiTests = 'src/ui/**/*.test.ts'

export default defineConfig({
    // Relative, so the build loads its files from any GitHub Pages path.
    base: './',
    resolve: { tsconfigPaths: true },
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
