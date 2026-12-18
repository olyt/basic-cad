import { type DrawingDocument } from '@/document/model/schema'

/** What browser tests can read from the running app. */
export interface TestHook {
    readonly drawing: () => DrawingDocument
}

declare global {
    interface Window {
        basicCad?: TestHook
    }
}

/** Puts the hook on `window.basicCad` for browser tests; production builds leave it out. */
export function exposeTestHook(hook: TestHook): void {
    if (import.meta.env.DEV) {
        window.basicCad = hook
    }
}
