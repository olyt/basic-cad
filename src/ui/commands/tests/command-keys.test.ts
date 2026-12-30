import { createRenderer, defineComponent, ref, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CommandInput } from '@/commands/command'
import {
    selectEntities,
    sendInput,
    startCommand,
    type CommandSession,
} from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import { createEditorSession } from '@/ui/editor/editor-session'
import {
    movesToCommandLine,
    pressCommandKey,
    useCommandKeys,
    type CommandLineState,
    type KeyPress,
} from '../command-keys'

interface PressOptions extends Partial<Omit<KeyPress, 'key' | 'focus'>> {
    readonly target?: object
    readonly isComposing?: boolean
    readonly repeat?: boolean
}

interface TestKeyEvent extends KeyPress {
    readonly target: object
    readonly isComposing: boolean
    preventDefault(): void
}

type KeyListener = (event: TestKeyEvent) => void

const ctrl = { ctrlKey: true }
const cmd = { metaKey: true }
const FIELD = 'input, select, textarea, [contenteditable]'

/** A key press on the page with no modifiers unless given; the code defaults to the QWERTY key for a letter. */
function keyPress(key: string, extras: Partial<KeyPress> = {}): KeyPress {
    return {
        key,
        code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        focus: 'page',
        ...extras,
    }
}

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

/** The session with the given command-line text. */
function withText(session: CommandSession, text = ''): CommandLineState {
    return { session, text }
}

/** A drawing with one committed line, LINE as the last command, and no command running. */
function committedLine(): CommandSession {
    return pressCommandKey(
        withText(drawing([point(0, 0), point(5, 0)])),
        keyPress('Enter'),
    )!.session
}

/** The number of lines in the drawing after a press, or undefined if the press is left to the page. */
function linesAfter(state: CommandLineState, press: KeyPress) {
    return pressCommandKey(state, press)?.session.history.document.entities
        .length
}

describe('command line keys', () => {
    it('ends a running command with Enter or Space from anywhere, keeping its segments', () => {
        const drawn = drawing([point(0, 0), point(5, 0), point(5, 5)])

        for (const key of ['Enter', ' ']) {
            for (const focus of ['command-line', 'button', 'page'] as const) {
                const ended = pressCommandKey(
                    withText(drawn),
                    keyPress(key, { focus }),
                )

                expect(ended?.session.active).toBeUndefined()
                expect(ended?.session.history.document.entities).toHaveLength(2)
                expect(ended?.session.history.undoStack).toHaveLength(1)
            }
        }
    })

    it('submits the typed text with Enter or Space and clears it', () => {
        const started = pressCommandKey(
            withText(createEditorSession('keys'), 'l'),
            keyPress(' ', { focus: 'command-line' }),
        )!
        const picked = pressCommandKey(
            withText(started.session, '0,0'),
            keyPress('Enter', { focus: 'command-line' }),
        )!

        expect(started.text).toBe('')
        expect(started.session.active?.command).toBe(lineCommand)
        expect(picked.text).toBe('')
        expect(picked.session.lastPoint).toEqual({ x: 0, y: 0 })
    })

    it('submits a distance toward the point the pointer aims at', () => {
        const state = {
            ...withText(drawing([point(0, 0)]), '50'),
            aim: () => ({ x: 0, y: 3 }),
        }

        expect(pressCommandKey(state, keyPress('Enter'))).toMatchObject({
            session: { lastPoint: { x: 0, y: 50 } },
            text: '',
        })
    })

    it('repeats the last command on Enter, unless a button has focus with no command running', () => {
        const committed = withText(committedLine())

        expect(
            pressCommandKey(committed, keyPress('Enter'))?.session.active
                ?.command,
        ).toBe(lineCommand)
        expect(
            pressCommandKey(committed, keyPress('Enter', { focus: 'button' })),
        ).toBeUndefined()
        expect(
            pressCommandKey(committed, keyPress(' ', { focus: 'button' })),
        ).toBeUndefined()
    })

    it('ends the command with Escape and clears the text and message', () => {
        const running = { ...drawing([point(0, 0)]), message: 'Earlier.' }
        const escaped = pressCommandKey(
            withText(running, '5,'),
            keyPress('Escape', { focus: 'button' }),
        )

        expect(escaped?.text).toBe('')
        expect(escaped?.session.active).toBeUndefined()
        expect(escaped?.session.message).toBeUndefined()
    })

    it('undoes with Ctrl or Cmd+Z and redoes with Shift as well', () => {
        const committed = withText(committedLine())
        const undone = withText(
            pressCommandKey(committed, keyPress('z', ctrl))!.session,
        )

        expect(linesAfter(committed, keyPress('z', ctrl))).toBe(0)
        expect(linesAfter(committed, keyPress('z', cmd))).toBe(0)
        expect(
            linesAfter(committed, keyPress('z', { ...ctrl, focus: 'button' })),
        ).toBe(0)
        expect(
            linesAfter(undone, keyPress('Z', { ...ctrl, shiftKey: true })),
        ).toBe(1)
        expect(
            linesAfter(undone, keyPress('z', { ...cmd, shiftKey: true })),
        ).toBe(1)
    })

    it('finds Z by position on Cyrillic layouts and by letter on others', () => {
        const committed = withText(committedLine())

        expect(
            linesAfter(committed, keyPress('я', { ...ctrl, code: 'KeyZ' })),
        ).toBe(0)
        expect(
            linesAfter(committed, keyPress('z', { ...ctrl, code: 'KeyW' })),
        ).toBe(0)
        expect(
            linesAfter(committed, keyPress('w', { ...ctrl, code: 'KeyZ' })),
        ).toBeUndefined()
        expect(
            linesAfter(committed, keyPress('ц', { ...ctrl, code: 'KeyW' })),
        ).toBeUndefined()
    })

    it('leaves Z to the page without Ctrl or Cmd, with Alt, with nothing to undo, or while a command runs', () => {
        const committed = withText(committedLine())
        const running = withText(drawing([point(0, 0), point(5, 0)]))
        const fresh = withText(createEditorSession('keys'))

        expect(pressCommandKey(committed, keyPress('z'))).toBeUndefined()
        expect(
            pressCommandKey(
                committed,
                keyPress('z', { ...ctrl, altKey: true }),
            ),
        ).toBeUndefined()
        expect(pressCommandKey(committed, keyPress('y', ctrl))).toBeUndefined()
        expect(pressCommandKey(fresh, keyPress('z', ctrl))).toBeUndefined()
        expect(pressCommandKey(running, keyPress('z', ctrl))).toBeUndefined()
    })

    it('leaves Ctrl or Cmd+Z to the command line while it has text to edit', () => {
        const typing = withText(committedLine(), '1,')

        expect(
            pressCommandKey(
                typing,
                keyPress('z', { ...ctrl, focus: 'command-line' }),
            ),
        ).toBeUndefined()
        expect(
            pressCommandKey(
                typing,
                keyPress('z', {
                    ...cmd,
                    shiftKey: true,
                    focus: 'command-line',
                }),
            ),
        ).toBeUndefined()
    })

    it('leaves every key to another field that has focus', () => {
        const running = withText(drawing([point(0, 0), point(5, 0)]))

        for (const key of ['Enter', ' ', 'Escape']) {
            expect(
                pressCommandKey(running, keyPress(key, { focus: 'field' })),
            ).toBeUndefined()
        }

        expect(
            pressCommandKey(
                withText(committedLine()),
                keyPress('z', { ...ctrl, focus: 'field' }),
            ),
        ).toBeUndefined()
    })

    it('moves typed characters to the command line from a button or the page only', () => {
        expect(movesToCommandLine(keyPress('l'))).toBe(true)
        expect(movesToCommandLine(keyPress('L', { shiftKey: true }))).toBe(true)
        expect(movesToCommandLine(keyPress('@', { focus: 'button' }))).toBe(
            true,
        )
        expect(movesToCommandLine(keyPress('л'))).toBe(true)
        expect(
            movesToCommandLine(keyPress('l', { focus: 'command-line' })),
        ).toBe(false)
        expect(movesToCommandLine(keyPress('l', { focus: 'field' }))).toBe(
            false,
        )
        expect(movesToCommandLine(keyPress(' '))).toBe(false)
        expect(movesToCommandLine(keyPress('Tab'))).toBe(false)
        expect(movesToCommandLine(keyPress('l', ctrl))).toBe(false)
        expect(movesToCommandLine(keyPress('l', cmd))).toBe(false)
        expect(movesToCommandLine(keyPress('l', { altKey: true }))).toBe(false)
    })
})

/** A drawing with one committed line, selected. */
function selectedLine(): CommandSession {
    const committed = committedLine()
    const { id } = committed.history.document.entities[0]!

    return selectEntities(committed, [id])
}

describe('erase keys', () => {
    it('erases the selection with Delete or Backspace while the command line is empty', () => {
        for (const key of ['Delete', 'Backspace']) {
            for (const focus of ['command-line', 'button', 'page'] as const) {
                const erased = pressCommandKey(
                    withText(selectedLine()),
                    keyPress(key, { focus }),
                )

                expect(erased?.session.history.document.entities).toEqual([])
                expect(erased?.session.history.undoStack).toHaveLength(2)
            }
        }
    })

    it('leaves Delete and Backspace alone with nothing selected, with text to edit, with a modifier, or in another field', () => {
        const selected = withText(selectedLine())

        expect(
            pressCommandKey(withText(committedLine()), keyPress('Delete')),
        ).toBeUndefined()
        expect(
            pressCommandKey(
                withText(selectedLine(), '1,'),
                keyPress('Backspace', { focus: 'command-line' }),
            ),
        ).toBeUndefined()
        expect(
            pressCommandKey(selected, keyPress('Backspace', cmd)),
        ).toBeUndefined()
        expect(
            pressCommandKey(selected, keyPress('Delete', ctrl)),
        ).toBeUndefined()
        expect(
            pressCommandKey(selected, keyPress('Delete', { altKey: true })),
        ).toBeUndefined()
        expect(
            pressCommandKey(selected, keyPress('Delete', { focus: 'field' })),
        ).toBeUndefined()
    })

    it('erases the selection when E is submitted, or says to select something first', () => {
        const submit = keyPress('Enter', { focus: 'command-line' })
        const refused = pressCommandKey(withText(committedLine(), 'E'), submit)

        expect(linesAfter(withText(selectedLine(), 'e'), submit)).toBe(0)
        expect(refused?.session.message).toBe(
            'Select something to erase first.',
        )
        expect(refused?.session.history.document.entities).toHaveLength(1)
    })
})

/** Stands in for a DOM element; it matches only the given selectors. */
class TestElement {
    constructor(private readonly selectors: readonly string[] = []) {}

    /** This element if it matches the selector, otherwise null. */
    closest(selector: string) {
        return this.selectors.includes(selector) ? this : null
    }
}

/** Mounts a component that uses the command line keys, with a fake window and input. */
function mountKeys(session: CommandSession, initialText = '') {
    const listeners = new Set<KeyListener>()
    const state = shallowRef(session)
    const text = ref(initialText)
    const paused = ref(false)
    const onSave = vi.fn()
    const onToggleOrtho = vi.fn()
    const commandLine = { focus: vi.fn() }
    const input = shallowRef(commandLine as unknown as HTMLInputElement)

    vi.stubGlobal('Element', TestElement)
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
            useCommandKeys({
                session: () => state.value,
                paused: () => paused.value,
                text,
                input,
                onChange: (next) => (state.value = next),
                onSave,
                onToggleOrtho,
            })

            return () => null
        }),
    )

    app.mount({})

    /** Presses a key and tells whether the page's default action was stopped. */
    const press = (key: string, options: PressOptions = {}) => {
        const { target = new TestElement(), isComposing = false } = options
        const preventDefault = vi.fn()
        const event = {
            ...keyPress(key, options),
            target,
            isComposing,
            preventDefault,
        }

        for (const listener of listeners) {
            listener(event)
        }

        return preventDefault.mock.calls.length > 0
    }

    return {
        app,
        state,
        text,
        paused,
        commandLine,
        listeners,
        press,
        onSave,
        onToggleOrtho,
    }
}

afterEach(() => vi.unstubAllGlobals())

describe('command line keys in the window', () => {
    it('saves on Ctrl or Cmd+S without submitting the command input', () => {
        const { app, commandLine, press, onSave, text } = mountKeys(
            drawing([point(0, 0)]),
            '100,',
        )

        expect(press('s', { ...ctrl, target: commandLine })).toBe(true)
        expect(press('S', { ...cmd, code: 'KeyX' })).toBe(true)
        expect(press('ы', { ...ctrl, code: 'KeyS' })).toBe(true)
        expect(onSave).toHaveBeenCalledTimes(3)
        expect(text.value).toBe('100,')
        app.unmount()
    })

    it('leaves other keys, combinations and composing text alone', () => {
        const { app, press, onSave } = mountKeys(createEditorSession('keys'))

        expect(press('s')).toBe(false)
        expect(press('x', { ...cmd, code: 'KeyS' })).toBe(false)
        expect(press('s', { ...ctrl, ...cmd })).toBe(false)
        expect(press('s', { ...ctrl, shiftKey: true })).toBe(false)
        expect(press('s', { ...cmd, altKey: true })).toBe(false)
        expect(press('s', { ...ctrl, isComposing: true })).toBe(false)
        expect(onSave).not.toHaveBeenCalled()
        app.unmount()
    })

    it('blocks browser Save while repeating or paused without starting a write', () => {
        const { app, paused, press, onSave } = mountKeys(
            createEditorSession('keys'),
        )

        expect(press('s', { ...cmd, repeat: true })).toBe(true)
        paused.value = true
        expect(press('s', ctrl)).toBe(true)
        expect(onSave).not.toHaveBeenCalled()
        app.unmount()
    })

    it('toggles ortho once per F8 press from anywhere, leaving the command and typed text alone', () => {
        const { app, state, text, commandLine, press, onToggleOrtho } =
            mountKeys(drawing([point(0, 0)]), '100,')
        const before = state.value

        expect(press('F8')).toBe(true)
        expect(press('F8', { target: commandLine })).toBe(true)
        expect(press('F8', { target: new TestElement(['button']) })).toBe(true)
        expect(onToggleOrtho).toHaveBeenCalledTimes(3)
        expect(press('F8', { repeat: true })).toBe(true)
        expect(onToggleOrtho).toHaveBeenCalledTimes(3)
        expect(state.value).toBe(before)
        expect(text.value).toBe('100,')
        app.unmount()
    })

    it('leaves F8 to the browser with a modifier or while paused', () => {
        const { app, paused, press, onToggleOrtho } = mountKeys(
            createEditorSession('keys'),
        )

        expect(press('F8', ctrl)).toBe(false)
        expect(press('F8', { shiftKey: true })).toBe(false)
        expect(press('F9')).toBe(false)
        paused.value = true
        expect(press('F8')).toBe(false)
        expect(onToggleOrtho).not.toHaveBeenCalled()
        app.unmount()
    })

    it('submits the text typed in the command line, clears it, and stops the key', () => {
        const { app, state, text, commandLine, press } = mountKeys(
            createEditorSession('keys'),
            'L',
        )

        expect(press('Enter', { target: commandLine })).toBe(true)
        expect(state.value.active?.command).toBe(lineCommand)
        expect(text.value).toBe('')
        app.unmount()
    })

    it('ends a running command with Space on a button instead of pressing the button', () => {
        const { app, state, press } = mountKeys(
            drawing([point(0, 0), point(5, 0)]),
        )
        const button = new TestElement(['button'])

        expect(press(' ', { target: button })).toBe(true)
        expect(state.value.active).toBeUndefined()
        expect(press(' ', { target: button })).toBe(false)
        app.unmount()
    })

    it('moves typing on a button or the page to the command line without taking the key', () => {
        const { app, commandLine, press } = mountKeys(
            createEditorSession('keys'),
        )

        expect(press('l', { target: new TestElement(['button']) })).toBe(false)
        expect(press('0')).toBe(false)
        expect(press('l', { target: commandLine })).toBe(false)
        expect(press('l', { target: new TestElement([FIELD]) })).toBe(false)
        expect(commandLine.focus).toHaveBeenCalledTimes(2)
        app.unmount()
    })

    it('leaves keys alone while an input method composes text', () => {
        const { app, state, press } = mountKeys(
            drawing([point(0, 0), point(5, 0)]),
        )

        expect(press('Enter', { isComposing: true })).toBe(false)
        expect(state.value.active).toBeDefined()
        app.unmount()
    })

    it('leaves keys alone while paused', () => {
        const { app, state, text, paused, commandLine, press } =
            mountKeys(selectedLine())
        const before = state.value

        paused.value = true
        expect(press('Delete')).toBe(false)
        expect(press('l')).toBe(false)
        expect(press('z', { ctrlKey: true })).toBe(false)
        expect(state.value).toBe(before)
        expect(commandLine.focus).not.toHaveBeenCalled()

        paused.value = false
        expect(press('Delete')).toBe(true)
        expect(state.value.history.document.entities).toEqual([])
        expect(text.value).toBe('')
        app.unmount()
    })

    it('stops listening when the component unmounts', () => {
        const { app, listeners } = mountKeys(drawing([]))

        expect(listeners.size).toBe(1)
        app.unmount()
        expect(listeners.size).toBe(0)
    })
})
