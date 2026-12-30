import { onBeforeUnmount, onMounted, type Ref, type ShallowRef } from 'vue'
import {
    escapeCommand,
    redoSession,
    startCommand,
    undoSession,
    type CommandSession,
} from '@/commands/command-session'
import { eraseCommand } from '@/commands/erase-command'
import { submitTypedInput } from '@/commands/typed-input'
import { type Vector2 } from '@/geometry/math/vector'
import { COMMANDS } from './tools'

/** Where a key press lands: the command line, a button, another field, or the rest of the page. */
export type KeyFocus = 'command-line' | 'button' | 'field' | 'page'

/** The parts of a keyboard event that pick an action, and where focus is. */
export interface KeyPress extends Pick<
    KeyboardEvent,
    'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
> {
    readonly focus: KeyFocus
}

/** The session, the command line's text, and the point a click would give now, for a typed distance. */
export interface CommandLineState {
    readonly session: CommandSession
    readonly text: string
    readonly aim?: () => Vector2 | undefined
}

/** A report pauses command input, save requests and the ortho key. */
export interface CommandKeysOptions {
    readonly session: () => CommandSession
    readonly paused: () => boolean
    readonly text: Ref<string>
    readonly input: Readonly<ShallowRef<HTMLInputElement | null>>
    readonly aim?: () => Vector2 | undefined
    readonly onChange: (session: CommandSession) => void
    readonly onSave?: () => void
    readonly onToggleOrtho?: () => void
}

type KeyHandler = (
    state: CommandLineState,
    press: KeyPress,
) => CommandLineState | undefined

type SessionAction = (session: CommandSession) => CommandSession

const SUBMIT_KEYS = new Set(['Enter', ' '])
// The Mac's Delete key sends Backspace.
const ERASE_KEYS = new Set(['Delete', 'Backspace'])
const FIELDS = 'input, select, textarea, [contenteditable]'

/** Whether no Ctrl, Cmd or Alt is held. */
function isPlain(press: KeyPress): boolean {
    return !press.ctrlKey && !press.metaKey && !press.altKey
}

/** Fall back to the physical key on layouts without Latin letters. */
function isLetter({ key, code }: KeyPress, letter: 's' | 'z'): boolean {
    const latinLetter = /^[a-z]$/i.test(key)

    return latinLetter
        ? key.toLowerCase() === letter
        : code === `Key${letter.toUpperCase()}`
}

function isSaveShortcut(press: KeyPress): boolean {
    const ctrlOrCmd = press.ctrlKey !== press.metaKey

    return ctrlOrCmd && !press.altKey && !press.shiftKey && isLetter(press, 's')
}

/** Whether a press is F8 alone, AutoCAD's ortho key. */
function isOrthoKey(press: KeyPress): boolean {
    return press.key === 'F8' && isPlain(press) && !press.shiftKey
}

/** Undo for Ctrl/Cmd+Z, Redo with Shift as well, or undefined for any other press. */
function historyAction(press: KeyPress): SessionAction | undefined {
    const shortcut = (press.ctrlKey || press.metaKey) && !press.altKey

    if (!shortcut) {
        return undefined
    }

    if (!isLetter(press, 'z')) {
        return undefined
    }

    return press.shiftKey ? redoSession : undoSession
}

/** Enter and Space submit the text: they answer a running command from anywhere, and start or repeat one unless a button has focus. */
function submitKey(
    state: CommandLineState,
    press: KeyPress,
): CommandLineState | undefined {
    if (!SUBMIT_KEYS.has(press.key)) {
        return undefined
    }

    const idleOnButton =
        state.session.active === undefined && press.focus === 'button'

    if (idleOnButton) {
        return undefined
    }

    const { text, aim } = state
    const typed = { text, aim, registry: COMMANDS }

    return { session: submitTypedInput(state.session, typed), text: '' }
}

/** Escape ends the running command and clears the text and message. */
function escapeKey(
    state: CommandLineState,
    press: KeyPress,
): CommandLineState | undefined {
    if (press.key !== 'Escape') {
        return undefined
    }

    return { session: escapeCommand(state.session), text: '' }
}

/** Ctrl/Cmd+Z undoes and with Shift redoes, unless the command line has text to edit or there is nothing to move. */
function historyKey(
    state: CommandLineState,
    press: KeyPress,
): CommandLineState | undefined {
    const action = historyAction(press)

    if (action === undefined) {
        return undefined
    }

    if (state.text !== '') {
        return undefined
    }

    const session = action(state.session)

    return session === state.session ? undefined : { ...state, session }
}

/** Delete erases the selection while the command line is empty. */
function eraseKey(
    state: CommandLineState,
    press: KeyPress,
): CommandLineState | undefined {
    if (!ERASE_KEYS.has(press.key)) {
        return undefined
    }

    if (!isPlain(press)) {
        return undefined
    }

    if (state.text !== '') {
        return undefined
    }

    if (state.session.selection.length === 0) {
        return undefined
    }

    return { ...state, session: startCommand(state.session, eraseCommand) }
}

const KEY_HANDLERS: readonly KeyHandler[] = [
    submitKey,
    escapeKey,
    historyKey,
    eraseKey,
]

/** The command line after a key press, or undefined to leave the key to the page. Other fields keep all their keys. */
export function pressCommandKey(
    state: CommandLineState,
    press: KeyPress,
): CommandLineState | undefined {
    if (press.focus === 'field') {
        return undefined
    }

    for (const handle of KEY_HANDLERS) {
        const next = handle(state, press)

        if (next !== undefined) {
            return next
        }
    }

    return undefined
}

/** Whether a press types a character, so that it belongs in the command line when focus is on a button or the page. */
export function movesToCommandLine(press: KeyPress): boolean {
    const plain = isPlain(press)
    const character = press.key.length === 1 && press.key !== ' '
    const outside = press.focus === 'button' || press.focus === 'page'

    return plain && character && outside
}

/** Where a key event lands. */
function keyFocus(
    target: EventTarget | null,
    commandLine: HTMLInputElement | null,
): KeyFocus {
    if (target === commandLine) {
        return 'command-line'
    }

    if (!(target instanceof Element)) {
        return 'page'
    }

    if (target.closest('button') !== null) {
        return 'button'
    }

    return target.closest(FIELDS) === null ? 'page' : 'field'
}

/** The key press an event makes. */
function keyPress(event: KeyboardEvent, focus: KeyFocus): KeyPress {
    const { key, code, ctrlKey, metaKey, altKey, shiftKey } = event

    return { key, code, ctrlKey, metaKey, altKey, shiftKey, focus }
}

/** Takes the key from the browser and runs the action, but not again while the key is held. */
function runShortcut(event: KeyboardEvent, action?: () => void): void {
    event.preventDefault()

    if (!event.repeat) {
        action?.()
    }
}

/** While the component is mounted, the window's key presses reach the command line before the focused control, and typing moves to it. */
export function useCommandKeys(options: CommandKeysOptions): void {
    const { session, paused, text, input, aim, onChange } = options
    const { onSave, onToggleOrtho } = options

    const onKeydown = (event: KeyboardEvent) => {
        // Enter also confirms text composed with an input method.
        if (event.isComposing) {
            return
        }

        const press = keyPress(event, keyFocus(event.target, input.value))

        if (isSaveShortcut(press)) {
            // Suppress the browser's Save Page dialog even while a report is open.
            runShortcut(event, paused() ? undefined : onSave)

            return
        }

        if (paused()) {
            return
        }

        if (isOrthoKey(press)) {
            runShortcut(event, onToggleOrtho)

            return
        }

        const next = pressCommandKey(
            { session: session(), text: text.value, aim },
            press,
        )

        if (next !== undefined) {
            event.preventDefault()
            text.value = next.text
            onChange(next.session)

            return
        }

        // Focusing now lets the browser deliver the typed character to the input.
        if (movesToCommandLine(press)) {
            input.value?.focus()
        }
    }

    onMounted(() => window.addEventListener('keydown', onKeydown))
    onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
