import { type Vector2 } from '../geometry/math/vector'
import { type CommandRegistry } from './command-registry'
import { sendInput, startCommand, type CommandSession } from './command-session'
import { parseCoordinate } from './coordinate-input'

// Relative input before any point is accepted starts from the origin, as in AutoCAD.
const ORIGIN: Vector2 = { x: 0, y: 0 }

/** Text typed at the command line, and the commands it can name. */
export interface TypedInput {
    readonly text: string
    readonly registry: CommandRegistry
}

/** Starts the named command, repeats the last one for empty text, or says the name is unknown. */
function startTyped(
    session: CommandSession,
    { text, registry }: TypedInput,
): CommandSession {
    const command = text === '' ? session.lastCommand : registry.find(text)

    if (command !== undefined) {
        return startCommand(session, command)
    }

    if (text === '') {
        return session
    }

    return { ...session, message: `Unknown command "${text}".` }
}

/** Gives the running command Enter for empty text, or the typed point; `@` input is measured from the last point. */
function answerTyped(session: CommandSession, text: string): CommandSession {
    if (text === '') {
        return sendInput(session, { kind: 'enter' })
    }

    const coordinate = parseCoordinate(text)

    if (coordinate.kind === 'invalid') {
        return { ...session, message: coordinate.message }
    }

    if (coordinate.kind === 'absolute') {
        return sendInput(session, { kind: 'point', point: coordinate.point })
    }

    const from = session.lastPoint ?? ORIGIN
    const { offset } = coordinate
    const point = { x: from.x + offset.x, y: from.y + offset.y }

    return sendInput(session, { kind: 'point', point })
}

/** What Enter does with the command line's text: with no command running it starts one, otherwise it answers the running command. */
export function submitTypedInput(
    session: CommandSession,
    input: TypedInput,
): CommandSession {
    const text = input.text.trim()

    return session.active === undefined
        ? startTyped(session, { ...input, text })
        : answerTyped(session, text)
}
