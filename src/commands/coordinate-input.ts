import { perpendicular, scale, type Vector2 } from '../geometry/math/vector'

export type CoordinateInputKind =
    'absolute' | 'relative' | 'distance' | 'invalid'

interface InputOf<Kind extends CoordinateInputKind> {
    readonly kind: Kind
}

/** A point typed as `x,y`. */
export interface AbsolutePoint extends InputOf<'absolute'> {
    readonly point: Vector2
}

/** An offset from the last point, typed as `@dx,dy` or `@distance<angle`. */
export interface RelativeOffset extends InputOf<'relative'> {
    readonly offset: Vector2
}

/** A distance from the last point toward the pointer, typed as a number. */
export interface PointerDistance extends InputOf<'distance'> {
    readonly distance: number
}

/** Text that isn't a coordinate, and the message to show for it. */
export interface InvalidCoordinate extends InputOf<'invalid'> {
    readonly message: string
}

export type CoordinateInput =
    AbsolutePoint | RelativeOffset | PointerDistance | InvalidCoordinate

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`
const DISTANCE = new RegExp(`^${NUMBER}$`)
const CARTESIAN = new RegExp(`^(${NUMBER}),(${NUMBER})$`)
const POLAR = new RegExp(`^(${NUMBER})<(${NUMBER})$`)
const RELATIVE_MARK = '@'
const DEGREES_PER_TURN = 360
const DEGREES_PER_QUARTER = 90
const QUARTERS_PER_TURN = 4
const FORMAT_MESSAGE =
    'Enter a point as x,y, @dx,dy or @distance<angle, or just a distance.'
const RANGE_MESSAGE = 'The number is too large.'

/** Turns −0 into 0, which the document would otherwise store as a different value. */
function unsignedZero(value: number): number {
    return value + 0
}

/** The two numbers of a matched pair, or undefined if either is beyond the number range. */
function numberPair(match: RegExpExecArray): Vector2 | undefined {
    const x = unsignedZero(Number(match[1]))
    const y = unsignedZero(Number(match[2]))
    const finite = Number.isFinite(x) && Number.isFinite(y)

    return finite ? { x, y } : undefined
}

/** Turns a vector counterclockwise by whole quarter turns, exactly. */
function quarterTurns(value: Vector2, count: number): Vector2 {
    return count === 0 ? value : quarterTurns(perpendicular(value), count - 1)
}

/** The unit direction at an angle in degrees, counterclockwise from +X; exact at every quarter turn. */
function direction(degrees: number): Vector2 {
    // Keep the signed offset from the nearest axis. Adding 360 can erase it.
    const turn = degrees % DEGREES_PER_TURN
    const quarters = Math.round(turn / DEGREES_PER_QUARTER)
    const radians = ((turn - quarters * DEGREES_PER_QUARTER) * Math.PI) / 180

    return quarterTurns(
        { x: Math.cos(radians), y: Math.sin(radians) },
        (quarters + QUARTERS_PER_TURN) % QUARTERS_PER_TURN,
    )
}

/** The offset typed as `distance<angle`. */
function polarOffset({ x: distance, y: degrees }: Vector2): Vector2 {
    const { x, y } = scale(direction(degrees), distance)

    return { x: unsignedZero(x), y: unsignedZero(y) }
}

/** The input for a number on its own, or undefined for any other text. */
function readDistance(text: string): CoordinateInput | undefined {
    if (!DISTANCE.test(text)) {
        return undefined
    }

    const distance = unsignedZero(Number(text))

    return Number.isFinite(distance)
        ? { kind: 'distance', distance }
        : { kind: 'invalid', message: RANGE_MESSAGE }
}

/** The input for the numbers after the optional `@`, or undefined if they don't form a coordinate. */
function readCoordinate(
    body: string,
    relative: boolean,
): CoordinateInput | undefined {
    const cartesian = CARTESIAN.exec(body)
    const polar = relative ? POLAR.exec(body) : null
    const match = cartesian ?? polar

    if (match === null) {
        return undefined
    }

    const pair = numberPair(match)

    if (pair === undefined) {
        return { kind: 'invalid', message: RANGE_MESSAGE }
    }

    if (!relative) {
        return { kind: 'absolute', point: pair }
    }

    return { kind: 'relative', offset: polar ? polarOffset(pair) : pair }
}

/** Reads a typed point: `x,y`, `@dx,dy` and `@distance<angle` from the last point, or a distance toward the pointer. Angles are degrees. */
export function parseCoordinate(text: string): CoordinateInput {
    const relative = text.startsWith(RELATIVE_MARK)
    const body = relative ? text.slice(RELATIVE_MARK.length) : text

    return (
        readDistance(text) ??
        readCoordinate(body, relative) ?? {
            kind: 'invalid',
            message: FORMAT_MESSAGE,
        }
    )
}
