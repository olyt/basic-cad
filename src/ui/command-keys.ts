import { onBeforeUnmount, onMounted, type ShallowRef } from 'vue'
import {
    escapeCommand,
    redoSession,
    sendInput,
    undoSession,
    type CommandSession,
} from '../commands/command-session'

/** The parts of a keyboard event that pick an action. */
export type KeyPress = Pick<
    KeyboardEvent,
    'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
>

type SessionAction = (session: CommandSession) => CommandSession

const COMMAND_KEYS = new Map<string, SessionAction>([
    ['Enter', (session) => sendInput(session, { kind: 'enter' })],
    ['Escape', escapeCommand],
])

/** Whether the press is the Z key: by its letter, or by its position on layouts without Latin letters, such as Cyrillic. */
function isZKey({ key, code }: KeyPress): boolean {
    const latinLetter = /^[a-z]$/i.test(key)

    return latinLetter ? key.toLowerCase() === 'z' : code === 'KeyZ'
}

/** Undo for Ctrl/Cmd+Z, Redo with Shift as well, or undefined for any other press. */
function historyAction(press: KeyPress): SessionAction | undefined {
    const shortcut = (press.ctrlKey || press.metaKey) && !press.altKey

    if (!shortcut) {
        return undefined
    }

    if (!isZKey(press)) {
        return undefined
    }

    return press.shiftKey ? redoSession : undoSession
}

/** The session after a key press: Enter and Escape go to a running command, Undo and Redo work when none runs. Undefined if nothing takes the key. */
export function pressCommandKey(
    session: CommandSession,
    press: KeyPress,
): CommandSession | undefined {
    const running = session.active !== undefined
    const action = running ? COMMAND_KEYS.get(press.key) : historyAction(press)

    return action?.(session)
}

/** While the component is mounted, the window's key presses reach the session before the focused control. */
export function useCommandKeys(session: ShallowRef<CommandSession>): void {
    const onKeydown = (event: KeyboardEvent) => {
        const next = pressCommandKey(session.value, event)

        if (next === undefined) {
            return
        }

        event.preventDefault()
        session.value = next
    }

    onMounted(() => window.addEventListener('keydown', onKeydown))
    onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
