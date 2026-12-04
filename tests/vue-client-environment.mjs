// Compile Vue templates for client mounting with a test-provided renderer.
export default {
    name: 'vue-client',
    viteEnvironment: 'client',
    setup: () => ({ teardown() {} }),
}
