import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CommandInput } from '@/commands/command'
import {
    redoSession,
    sendInput,
    startCommand,
    undoSession,
    type CommandSession,
} from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import {
    captureDocumentRevision,
    markSaved,
} from '@/document/history/save-markers'
import { createEditorSession } from '@/ui/editor/editor-session'
import {
    downloadStatus,
    hasUnsavedChanges,
    pageTitle,
    recordDownload,
    startBaseline,
    useUnloadWarning,
    useUnsavedTitle,
} from '../unsaved-changes'

const ENTER: CommandInput = { kind: 'enter' }

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** The session after LINE draws one segment from (x, 0) to (x, 1). */
function drawLine(session: CommandSession, x: number): CommandSession {
    return [point(x, 0), point(x, 1), ENTER].reduce(
        sendInput,
        startCommand(session, lineCommand),
    )
}

afterEach(() => vi.unstubAllGlobals())

describe('unsaved changes', () => {
    it('has none in a new drawing, and follows edits, undo, redo and new branches', () => {
        const start = createEditorSession('unsaved')
        const baseline = startBaseline(start.history.document)
        const unsaved = (session: CommandSession) =>
            hasUnsavedChanges(session.history.document, baseline)
        const drawn = drawLine(start, 0)
        const undone = undoSession(drawn)

        expect(unsaved(start)).toBe(false)
        expect(unsaved(drawn)).toBe(true)
        expect(unsaved(undone)).toBe(false)
        expect(unsaved(redoSession(undone))).toBe(true)
        expect(unsaved(drawLine(undone, 5))).toBe(true)
    })

    it('starts from the revision the drawing has when it comes in', () => {
        const drawn = drawLine(createEditorSession('unsaved'), 0)
        const baseline = startBaseline(drawn.history.document)
        const unsaved = (session: CommandSession) =>
            hasUnsavedChanges(session.history.document, baseline)

        expect(unsaved(drawn)).toBe(false)
        expect(unsaved(undoSession(drawn))).toBe(true)
    })

    it('compares with the last save once there is one, not with the start', () => {
        const start = createEditorSession('unsaved')
        const drawn = drawLine(start, 0)
        const { markers } = startBaseline(start.history.document)
        const baseline = {
            markers: markSaved(
                markers,
                captureDocumentRevision(drawn.history.document),
            ),
            startRevision: start.history.document.revision,
        }
        const unsaved = (session: CommandSession) =>
            hasUnsavedChanges(session.history.document, baseline)
        const more = drawLine(drawn, 5)

        expect(unsaved(drawn)).toBe(false)
        expect(unsaved(more)).toBe(true)
        expect(unsaved(undoSession(more))).toBe(false)
        expect(unsaved(undoSession(undoSession(more)))).toBe(true)
    })

    it('marks a download as exported only, and says it started while the drawing is as downloaded', () => {
        const start = createEditorSession('unsaved')
        const drawn = drawLine(start, 0)
        const before = startBaseline(start.history.document)
        const baseline = recordDownload(before, {
            document: drawn.history.document,
            fileName: 'plan.dxf',
        })
        const status = (session: CommandSession) =>
            downloadStatus(session.history.document, baseline)
        const more = drawLine(drawn, 5)

        expect(baseline).toEqual({
            ...before,
            markers: {
                ...before.markers,
                lastExported: drawn.history.document.revision,
            },
            downloadedAs: 'plan.dxf',
        })
        expect(hasUnsavedChanges(drawn.history.document, baseline)).toBe(true)
        expect(downloadStatus(drawn.history.document, before)).toBeUndefined()
        expect(status(drawn)).toBe('Download started: plan.dxf')
        expect(status(more)).toBeUndefined()
        expect(status(undoSession(more))).toBe('Download started: plan.dxf')
    })

    it('refuses a baseline from another drawing', () => {
        const baseline = startBaseline(
            createEditorSession('first').history.document,
        )

        expect(() =>
            hasUnsavedChanges(
                createEditorSession('second').history.document,
                baseline,
            ),
        ).toThrow(RangeError)
    })

    it('stars the page title while there are unsaved changes', async () => {
        const page = { title: '' }
        const unsaved = ref(false)
        const scope = effectScope()

        vi.stubGlobal('document', page)
        expect(pageTitle(false)).toBe('basic-cad')
        expect(pageTitle(true)).toBe('* basic-cad')

        scope.run(() => useUnsavedTitle(() => unsaved.value))
        expect(page.title).toBe('basic-cad')

        unsaved.value = true
        await nextTick()
        expect(page.title).toBe('* basic-cad')
        scope.stop()
    })

    it('listens for unload only while dirty and removes the listener on unmount', async () => {
        const page = new EventTarget()
        const added = vi.spyOn(page, 'addEventListener')
        const unsaved = ref(false)
        const scope = effectScope()
        const leave = () =>
            page.dispatchEvent(new Event('beforeunload', { cancelable: true }))

        vi.stubGlobal('window', page)
        scope.run(() => useUnloadWarning(() => unsaved.value))
        expect(added).not.toHaveBeenCalled()

        unsaved.value = true
        await nextTick()
        expect(leave()).toBe(false)

        unsaved.value = false
        await nextTick()
        expect(leave()).toBe(true)

        unsaved.value = true
        await nextTick()
        expect(leave()).toBe(false)
        scope.stop()
        expect(leave()).toBe(true)
    })
})
