import { type EntityProperties } from '../document/model/schema'
import { createLine, type Line } from '../geometry/curves/curve'
import { createPolyline } from '../geometry/curves/polyline'
import { pointsCoincide, type ModelTolerance } from '../geometry/math/tolerance'
import { type Vector2 } from '../geometry/math/vector'
import {
    type Command,
    type CommandInput,
    type CommandOption,
    type CommandOutcome,
    type CommandStep,
    type DocumentChanges,
} from './command'
import {
    FIRST_PROMPT,
    layerRefusal,
    LIMITS_MESSAGE,
    NEXT_PROMPT,
    rejected,
    rubberBand,
    SAME_POINT_MESSAGE,
    samePoint,
    withinLimits,
} from './drawing-rules'

const CLOSE: CommandOption = { name: 'Close', key: 'C' }
const UNDO: CommandOption = { name: 'Undo', key: 'U' }
const MIN_POINTS = 2
const MIN_POINTS_TO_CLOSE = 3

/** The new entity's properties, the drawing's tolerance and the points picked so far. */
interface PolylineDrawing {
    readonly properties: EntityProperties
    readonly tolerance: ModelTolerance
    readonly points: readonly Vector2[]
}

/** The lines from each point to the next. */
function segmentsThrough(points: readonly Vector2[]): Line[] {
    return points
        .slice(1)
        .map((point, index) => createLine(points[index]!, point))
}

/** One polyline through the points, or nothing before the first segment. */
function polylineChanges(
    { properties, tolerance, points }: PolylineDrawing,
    closed: boolean,
): DocumentChanges | undefined {
    if (points.length < MIN_POINTS) {
        return undefined
    }

    const segments = segmentsThrough(points)
    const geometry = createPolyline({ segments, closed }, tolerance)

    return { entities: { creates: [{ ...properties, geometry }] } }
}

/** The points ending exactly on the first one, which replaces a last point already there within tolerance. */
function closedPath({ points, tolerance }: PolylineDrawing): Vector2[] {
    const [first, last] = [points[0]!, points.at(-1)!]

    if (!pointsCoincide(first, last, tolerance)) {
        return [...points, first]
    }

    // The path may already have returned to the start before the last point.
    const path = points.slice(0, -1)

    return samePoint(path.at(-1)!, first) ? path : [...path, first]
}

/** Accepts a point, by the same rules as LINE. */
function addPoint(drawing: PolylineDrawing, point: Vector2): CommandOutcome {
    const { points } = drawing
    const last = points.at(-1)

    if (!withinLimits(point)) {
        return rejected(LIMITS_MESSAGE)
    }

    if (last !== undefined && samePoint(last, point)) {
        return rejected(SAME_POINT_MESSAGE)
    }

    return {
        kind: 'next',
        step: pointStep({ ...drawing, points: [...points, point] }),
    }
}

/** Ends the polyline with a segment back to its first point. */
function close(drawing: PolylineDrawing): CommandOutcome {
    const points = closedPath(drawing)

    return {
        kind: 'done',
        changes: polylineChanges({ ...drawing, points }, true),
    }
}

/** Takes back the last point. */
function undo(drawing: PolylineDrawing): CommandOutcome {
    const points = drawing.points.slice(0, -1)

    return {
        kind: 'next',
        step: pointStep({ ...drawing, points }),
        restorePreviousPoint: points.length === 0,
    }
}

/** What a point, Enter, Close or Undo does. */
function answer(drawing: PolylineDrawing, input: CommandInput): CommandOutcome {
    if (input.kind === 'point') {
        return addPoint(drawing, input.point)
    }

    if (input.kind === 'enter') {
        return { kind: 'done', changes: polylineChanges(drawing, false) }
    }

    return input.option === CLOSE ? close(drawing) : undo(drawing)
}

/** Undo from the first point on, and Close once there are two segments. */
function optionsAfter(points: readonly Vector2[]): readonly CommandOption[] {
    if (points.length === 0) {
        return []
    }

    return points.length < MIN_POINTS_TO_CLOSE ? [UNDO] : [CLOSE, UNDO]
}

/** The step that asks for the first or next point. */
function pointStep(drawing: PolylineDrawing): CommandStep {
    const { points } = drawing
    const last = points.at(-1)

    return {
        prompt: last === undefined ? FIRST_PROMPT : NEXT_PROMPT,
        options: optionsAfter(points),
        base: last,
        kept: polylineChanges(drawing, false),
        accept: (input) => answer(drawing, input),
        preview: (pointer) => rubberBand(last, pointer),
    }
}

/** The points make one polyline entity of straight segments. Enter or Escape keeps it open; Close closes it. */
export const plineCommand: Command = {
    name: 'Pline',
    alias: 'PL',
    start({ document }) {
        const { defaults, modelTolerance } = document
        const refusal = layerRefusal(document)

        if (refusal !== undefined) {
            return refusal
        }

        return {
            kind: 'next',
            step: pointStep({
                properties: defaults,
                tolerance: modelTolerance,
                points: [],
            }),
        }
    },
}
