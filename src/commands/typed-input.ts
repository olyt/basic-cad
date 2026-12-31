import {
    add,
    normalize,
    scale,
    subtract,
    type Vector2,
} from '../geometry/math/vector'
import { type CommandOption } from './command'
import { type CommandRegistry } from './command-registry'
import { sendInput, startCommand, type CommandSession } from './command-session'
import { parseCoordinate } from './coordinate-input'

// Relative input before any point is accepted starts from the origin, as in AutoCAD.
const ORIGIN: Vector2 = { x: 0, y: 0 }
const NO_BASE_MESSAGE =
    "A distance can't be used here. Type a point as x,y or @dx,dy."
const NO_DIRECTION_MESSAGE =
    'Move the pointer over the drawing, away from the last point, to set the direction.'

/** Text typed at the command line, the commands it can name, and the point a click would give now, if the pointer is over the drawing. */
export interface TypedInput {
    readonly text: string
    readonly registry: CommandRegistry
    readonly aim?: () => Vector2 | undefined
}

/** A typed distance and the point it goes toward, if any. */
interface AimedDistance {
    readonly distance: number
    readonly target?: Vector2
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

/** The option the running step offers under this key or name, in any letter case. */
function typedOption(
    { active }: CommandSession,
    text: string,
): CommandOption | undefined {
    const typed = text.toUpperCase()

    return active?.step.options?.find(({ key, name }) =>
        [key, name].some((label) => label.toUpperCase() === typed),
    )
}

/** The unit direction from one point to another, or undefined if there is none. */
function directionTo(
    from: Vector2,
    to: Vector2 | undefined,
): Vector2 | undefined {
    if (to === undefined) {
        return undefined
    }

    const offset = subtract(to, from)
    const same = offset.x === 0 && offset.y === 0

    return same ? undefined : normalize(offset)
}

/** Gives the running command the point that far from the one it draws from, toward the target; a negative distance goes the other way. */
function sendDistance(
    session: CommandSession,
    { distance, target }: AimedDistance,
): CommandSession {
    const base = session.active?.step.base

    if (base === undefined) {
        return { ...session, message: NO_BASE_MESSAGE }
    }

    const direction = directionTo(base, target)

    if (direction === undefined) {
        return { ...session, message: NO_DIRECTION_MESSAGE }
    }

    const point = add(base, scale(direction, distance))

    return sendInput(session, { kind: 'point', point })
}

/** Gives the running command Enter for empty text, or the typed option or point; `@` input is measured from the last point, and a distance goes toward the pointer. */
function answerTyped(
    session: CommandSession,
    { text, aim }: TypedInput,
): CommandSession {
    if (text === '') {
        return sendInput(session, { kind: 'enter' })
    }

    const option = typedOption(session, text)

    if (option !== undefined) {
        return sendInput(session, { kind: 'option', option })
    }

    const coordinate = parseCoordinate(text)

    if (coordinate.kind === 'invalid') {
        return { ...session, message: coordinate.message }
    }

    if (coordinate.kind === 'absolute') {
        return sendInput(session, { kind: 'point', point: coordinate.point })
    }

    if (coordinate.kind === 'distance') {
        const { distance } = coordinate

        return sendDistance(session, { distance, target: aim?.() })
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
    const typed = { ...input, text: input.text.trim() }

    return session.active === undefined
        ? startTyped(session, typed)
        : answerTyped(session, typed)
}
