import { createRenderer, defineComponent, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CommandInput } from '../commands/command'
import {
    sendInput,
    startCommand,
    type CommandSession,
} from '../commands/command-session'
import { lineCommand } from '../commands/line-command'
import { pressCommandKey, useCommandKeys, type KeyPress } from './command-keys'
import { createEditorSession } from './editor-session'

type KeyListener = (event: KeyPress & { preventDefault(): void }) => void

/** A key press with no modifiers unless given; the code defaults to the QWERTY key for a letter. */
function keyPress(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
    return {
        key,
        code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        ...modifiers,
    }
}

const ctrl = { ctrlKey: true }
const cmd = { metaKey: true }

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
    const press = (key: string, modifiers: Partial<KeyPress> = {}) => {
        const preventDefault = vi.fn()

        for (const listener of listeners) {
            listener({ ...keyPress(key, modifiers), preventDefault })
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
            const ended = pressCommandKey(drawn, keyPress(key))

            expect(ended?.active).toBeUndefined()
            expect(ended?.history.document.entities).toHaveLength(2)
            expect(ended?.history.undoStack).toHaveLength(1)
        }
    })

    it('leaves other keys, and every key with no command running, to the page', () => {
        const drawn = drawing([point(0, 0), point(5, 0)])
        const idle = createEditorSession('keys')

        expect(pressCommandKey(drawn, keyPress('a'))).toBeUndefined()
        expect(pressCommandKey(drawn, keyPress(' '))).toBeUndefined()
        expect(pressCommandKey(drawn, keyPress('constructor'))).toBeUndefined()
        expect(pressCommandKey(idle, keyPress('Enter'))).toBeUndefined()
        expect(pressCommandKey(idle, keyPress('Escape'))).toBeUndefined()
    })

    it('undoes with Ctrl or Cmd+Z and redoes with Shift as well', () => {
        const drawn = pressCommandKey(
            drawing([point(0, 0), point(5, 0)]),
            keyPress('Enter'),
        )!
        const undone = pressCommandKey(drawn, keyPress('z', ctrl))!
        const lines = (session: CommandSession | undefined) =>
            session?.history.document.entities.length

        expect(lines(undone)).toBe(0)
        expect(lines(pressCommandKey(drawn, keyPress('z', cmd)))).toBe(0)
        expect(
            lines(
                pressCommandKey(
                    undone,
                    keyPress('Z', { ...ctrl, shiftKey: true }),
                ),
            ),
        ).toBe(1)
        expect(
            lines(
                pressCommandKey(
                    undone,
                    keyPress('z', { ...cmd, shiftKey: true }),
                ),
            ),
        ).toBe(1)
    })

    it('finds Z by position on Cyrillic layouts and by letter on others', () => {
        const drawn = pressCommandKey(
            drawing([point(0, 0), point(5, 0)]),
            keyPress('Enter'),
        )!
        const undoes = (press: KeyPress) =>
            pressCommandKey(drawn, press)?.history.undoStack.length === 0

        expect(undoes(keyPress('я', { ...ctrl, code: 'KeyZ' }))).toBe(true)
        expect(undoes(keyPress('z', { ...ctrl, code: 'KeyW' }))).toBe(true)
        expect(undoes(keyPress('w', { ...ctrl, code: 'KeyZ' }))).toBe(false)
        expect(undoes(keyPress('ц', { ...ctrl, code: 'KeyW' }))).toBe(false)
    })

    it('ignores Z without Ctrl or Cmd, with Alt, and while a command runs', () => {
        const committed = pressCommandKey(
            drawing([point(0, 0), point(5, 0)]),
            keyPress('Enter'),
        )!
        const running = drawing([point(0, 0), point(5, 0)])

        expect(pressCommandKey(committed, keyPress('z'))).toBeUndefined()
        expect(
            pressCommandKey(committed, keyPress('z', { shiftKey: true })),
        ).toBeUndefined()
        expect(
            pressCommandKey(
                committed,
                keyPress('z', { ...ctrl, altKey: true }),
            ),
        ).toBeUndefined()
        expect(pressCommandKey(committed, keyPress('y', ctrl))).toBeUndefined()
        expect(pressCommandKey(running, keyPress('z', ctrl))).toBeUndefined()
        expect(
            pressCommandKey(running, keyPress('z', { ...cmd, shiftKey: true })),
        ).toBeUndefined()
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
        expect(press('z', ctrl)).toBe(true)
        expect(state.value.history.document.entities).toHaveLength(0)
        expect(press('z', { ...ctrl, shiftKey: true })).toBe(true)
        expect(state.value.history.document.entities).toHaveLength(1)
        app.unmount()
    })

    it('stops listening when the component unmounts', () => {
        const { app, listeners } = mountKeys(drawing([]))

        expect(listeners.size).toBe(1)
        app.unmount()
        expect(listeners.size).toBe(0)
    })
})
