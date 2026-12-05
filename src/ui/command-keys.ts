import { onBeforeUnmount, onMounted, type ShallowRef } from 'vue'
import {
    escapeCommand,
    sendInput,
    type CommandSession,
} from '../commands/command-session'

const COMMAND_KEYS = new Map<
    string,
    (session: CommandSession) => CommandSession
>([
    ['Enter', (session) => sendInput(session, { kind: 'enter' })],
    ['Escape', escapeCommand],
])

/** The session after Enter or Escape reaches the running command, or undefined if no command takes the key. */
export function pressCommandKey(
    session: CommandSession,
    key: string,
): CommandSession | undefined {
    const action = COMMAND_KEYS.get(key)

    if (session.active === undefined) {
        return undefined
    }

    return action?.(session)
}

/** While the component is mounted, Enter and Escape go to the running command instead of the focused control. */
export function useCommandKeys(session: ShallowRef<CommandSession>): void {
    const onKeydown = (event: KeyboardEvent) => {
        const next = pressCommandKey(session.value, event.key)

        if (next === undefined) {
            return
        }

        event.preventDefault()
        session.value = next
    }

    onMounted(() => window.addEventListener('keydown', onKeydown))
    onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
