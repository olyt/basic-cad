import { createRenderer, defineComponent, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CommandInput } from '../commands/command'
import {
    sendInput,
    startCommand,
    type CommandSession,
} from '../commands/command-session'
import { lineCommand } from '../commands/line-command'
import { pressCommandKey, useCommandKeys } from './command-keys'
import { createEditorSession } from './editor-session'

type KeyListener = (event: { key: string; preventDefault(): void }) => void

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** LINE started on a new drawing, after the given points. */
function drawing(points: readonly CommandInput[]): CommandSession {
    return points.reduce(
        sendInput,
        startCommand(createEditorSession('keys'), lineCommand),
    )
}

/** Mounts a component that uses the command keys, with a fake window. */
function mountKeys(session: CommandSession) {
    const listeners = new Set<KeyListener>()
    const state = shallowRef(session)

    vi.stubGlobal('window', {
        addEventListener: (_type: string, listener: KeyListener) =>
            listeners.add(listener),
        removeEventListener: (_type: string, listener: KeyListener) =>
            listeners.delete(listener),
    })

    const renderer = createRenderer<object, object>({
        createElement: () => ({}),
        createText: () => ({}),
        createComment: () => ({}),
        insert: () => {},
        remove: () => {},
        setText: () => {},
        setElementText: () => {},
        patchProp: () => {},
        parentNode: () => null,
        nextSibling: () => null,
    })
    const app = renderer.createApp(
        defineComponent(() => {
            useCommandKeys(state)

            return () => null
        }),
    )

    app.mount({})

    /** Presses a key and tells whether the page's default action was stopped. */
    const press = (key: string) => {
        const preventDefault = vi.fn()

        for (const listener of listeners) {
            listener({ key, preventDefault })
        }

        return preventDefault.mock.calls.length > 0
    }

    return { app, state, listeners, press }
}

afterEach(() => vi.unstubAllGlobals())

describe('command keys', () => {
    it('gives Enter and Escape to the running command, keeping its segments', () => {
        const drawn = drawing([point(0, 0), point(5, 0), point(5, 5)])

        for (const key of ['Enter', 'Escape']) {
            const ended = pressCommandKey(drawn, key)

            expect(ended?.active).toBeUndefined()
            expect(ended?.history.document.entities).toHaveLength(2)
            expect(ended?.history.undoStack).toHaveLength(1)
        }
    })

    it('leaves other keys, and every key with no command running, to the page', () => {
        const drawn = drawing([point(0, 0), point(5, 0)])
        const idle = createEditorSession('keys')

        expect(pressCommandKey(drawn, 'a')).toBeUndefined()
        expect(pressCommandKey(drawn, ' ')).toBeUndefined()
        expect(pressCommandKey(drawn, 'constructor')).toBeUndefined()
        expect(pressCommandKey(idle, 'Enter')).toBeUndefined()
        expect(pressCommandKey(idle, 'Escape')).toBeUndefined()
    })

    it('ends the command from the window and stops the key reaching the focused control', () => {
        const { app, state, press } = mountKeys(
            drawing([point(0, 0), point(5, 0)]),
        )

        expect(press('a')).toBe(false)
        expect(state.value.active).toBeDefined()
        expect(press('Enter')).toBe(true)
        expect(state.value.active).toBeUndefined()
        expect(state.value.history.document.entities).toHaveLength(1)
        expect(press('Enter')).toBe(false)
        app.unmount()
    })

    it('stops listening when the component unmounts', () => {
        const { app, listeners } = mountKeys(drawing([]))

        expect(listeners.size).toBe(1)
        app.unmount()
        expect(listeners.size).toBe(0)
    })
})
