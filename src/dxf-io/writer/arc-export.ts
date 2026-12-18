import { FULL_TURN } from '../../geometry/math/angle'
import { type Arc } from '../../geometry/curves/curve'
import { integerCoordinates, roundRational } from '../../geometry/math/exact'
import { type ModelTolerance } from '../../geometry/math/tolerance'
import { arcAnglesFromDegrees } from '../entities/primitives'

const DEGREES_PER_RADIAN = 180 / Math.PI

/** Converts radians to degrees in [0, 360]; a tiny negative angle can round up to 360. */
function degreesOf(radians: number): number {
    const remainder = (radians * DEGREES_PER_RADIAN) % 360

    return remainder < 0 ? remainder + 360 : remainder
}

type DegreePair = readonly [from: number, to: number]
interface ArcSource {
    readonly arc: Arc
    readonly tolerance: ModelTolerance
}

/** Absolute value of a bigint. */
function magnitude(value: bigint): bigint {
    return value < 0n ? -value : value
}

/** Both endpoint rays rounded to degrees once from exact values, so a nearly full turn keeps its gap at the seam. */
function exactDegrees(arc: Arc): DegreePair {
    const {
        values: [start, sweep, turn],
    } = integerCoordinates([arc.startAngle, arc.sweep, FULL_TURN])
    const degrees = (ray: bigint) => {
        const wrapped = ((ray % turn) + turn) % turn

        return roundRational({ numerator: 360n * wrapped, denominator: turn })
    }
    const first = degrees(start)
    const last = degrees(start + sweep)

    return sweep > 0n ? [first, last] : [last, first]
}

/** Whether the importer reads the pair back within tolerance along the whole sweep. */
function preservesArc(source: ArcSource, pair: DegreePair): boolean {
    const decoded = arcAnglesFromDegrees(...pair)

    if (decoded === undefined) {
        return false
    }

    const { arc, tolerance } = source
    const {
        values: [start, sweep, from, span, turn, radius, budget, unit],
    } = integerCoordinates([
        arc.startAngle,
        arc.sweep,
        decoded.startAngle,
        decoded.sweep,
        FULL_TURN,
        arc.radius,
        tolerance.distance,
        1,
    ])
    const expectedFrom = sweep < 0n ? start + sweep : start
    const wrapped = (((from - expectedFrom) % turn) + turn) % turn
    const startError = wrapped > turn / 2n ? wrapped - turn : wrapped
    const sweepError = span - magnitude(sweep)

    // Angular error is linear along the sweep, so its two endpoint values bound every point.
    const withinBudget = (error: bigint) =>
        magnitude(error) * radius <= budget * unit
    // Endpoint checks alone can pass a tiny arc read as nearly full in a sub-tolerance circle.
    const sameSpan = magnitude(sweepError) < turn / 2n

    return (
        sameSpan &&
        withinBudget(startError) &&
        withinBudget(startError + sweepError)
    )
}

/** Whether ezdxf would draw the pair as nothing; that loses visible geometry only on an arc over half a turn. */
function drawsEmpty(source: ArcSource, [from, to]: DegreePair): boolean {
    const overHalfTurn = Math.abs(source.arc.sweep) > Math.PI
    // ezdxf 1.4.4 flattening skips raw angles this close before reducing them modulo 360.
    const coincident =
        Math.abs(to - from) <= 1e-9 * Math.max(Math.abs(from), Math.abs(to))

    return overHalfTurn && coincident
}

/** Whether the pair preserves the arc both as stored and as reduced to [0, 360). */
function readablePair(source: ArcSource, pair: DegreePair): boolean {
    if (drawsEmpty(source, pair)) {
        return false
    }

    if (!preservesArc(source, pair)) {
        return false
    }

    const [from, to] = pair
    // Some readers reduce both angles to [0, 360) in floating point before drawing.
    const normalize = (degrees: number) => {
        const value = degrees % 360

        return value < 0 ? value + 360 : value
    }
    const normalized: DegreePair = [normalize(from), normalize(to)]

    return (
        (from === normalized[0] && to === normalized[1]) ||
        preservesArc(source, normalized)
    )
}

/** Writes clockwise arcs from their end to their start, as DXF arcs are counterclockwise. */
export function exportArcAngles(
    arc: Arc,
    tolerance: ModelTolerance,
): DegreePair | undefined {
    const { startAngle, sweep } = arc
    const start = degreesOf(startAngle)
    const end = degreesOf(startAngle + sweep)
    const source = { arc, tolerance }
    const pair: DegreePair = sweep > 0 ? [start, end] : [end, start]

    if (readablePair(source, pair)) {
        return pair
    }

    const exact = exactDegrees(arc)

    if (readablePair(source, exact)) {
        return exact
    }

    const [from, to] = exact

    if (Math.abs(sweep) <= Math.PI || from <= to) {
        return undefined
    }

    // For a near-full arc, spell out the turn so external readers can draw it.
    const unwrapped: DegreePair[] = [
        [from, to + 360],
        [from - 360, to],
    ]

    return unwrapped.find((candidate) => readablePair(source, candidate))
}
