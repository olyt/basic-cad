import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEditorSession } from '../editor-session'
import { exposeTestHook, type TestHook } from '../test-hook'

const hook: TestHook = {
    drawing: () => createEditorSession('editor').history.document,
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
})

describe('test hook', () => {
    it('puts the hook on the window in development builds', () => {
        const window: Partial<Window> = {}

        vi.stubGlobal('window', window)
        exposeTestHook(hook)

        expect(window.basicCad).toBe(hook)
    })

    it('leaves the window alone in production builds', () => {
        const window: Partial<Window> = {}

        vi.stubGlobal('window', window)
        vi.stubEnv('DEV', false)
        exposeTestHook(hook)

        expect(window).toEqual({})
    })
})
