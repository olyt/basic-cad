import { type EntityProperties } from '../document/model/schema'
import { createLine, MAX_COORDINATE, type Line } from '../geometry/curves/curve'
import { type Vector2 } from '../geometry/math/vector'
import {
    type Command,
    type CommandOutcome,
    type CommandStep,
    type DocumentChanges,
    type NewEntity,
} from './command'

export const FIRST_PROMPT = 'Specify first point:'
export const NEXT_PROMPT = 'Specify next point:'
export const LIMITS_MESSAGE = `Points must be within ±${MAX_COORDINATE.toExponential()} drawing units.`
export const SAME_POINT_MESSAGE =
    'The next point must differ from the last one.'

/** The line properties, the accepted segments and the last point picked. */
interface LineDrawing {
    readonly properties: EntityProperties
    readonly segments: readonly NewEntity[]
    readonly last?: Vector2
}

/** Whether both coordinates are inside the drawing limits. */
export function withinLimits({ x, y }: Vector2): boolean {
    return Math.abs(x) <= MAX_COORDINATE && Math.abs(y) <= MAX_COORDINATE
}

/** Whether two points are exactly the same. */
export function samePoint(a: Vector2, b: Vector2): boolean {
    return a.x === b.x && a.y === b.y
}

/** Refuses to start or accept a point with a message. */
export function rejected(message: string): CommandOutcome {
    return { kind: 'rejected', message }
}

/** Every accepted segment, which Enter and Escape both commit. */
function acceptedSegments(
    segments: readonly NewEntity[],
): DocumentChanges | undefined {
    return segments.length > 0 ? { entities: { creates: segments } } : undefined
}

/** The segment from the last point to the pointer. */
export function rubberBand(
    last: Vector2 | undefined,
    pointer: Vector2,
): readonly Line[] {
    if (last === undefined) {
        return []
    }

    if (samePoint(last, pointer)) {
        return []
    }

    return [{ type: 'line', start: last, end: pointer }]
}

/** Accepts a point, adding a segment from the last one when there is one. */
function addPoint(drawing: LineDrawing, point: Vector2): CommandOutcome {
    const { last, segments, properties } = drawing

    if (!withinLimits(point)) {
        return rejected(LIMITS_MESSAGE)
    }

    if (last === undefined) {
        return { kind: 'next', step: pointStep({ ...drawing, last: point }) }
    }

    if (samePoint(last, point)) {
        return rejected(SAME_POINT_MESSAGE)
    }

    const segment = { ...properties, geometry: createLine(last, point) }

    return {
        kind: 'next',
        step: pointStep({
            properties,
            segments: [...segments, segment],
            last: point,
        }),
    }
}

/** The step that asks for the first or next point. */
function pointStep(drawing: LineDrawing): CommandStep {
    const { last } = drawing
    const kept = acceptedSegments(drawing.segments)

    return {
        prompt: last === undefined ? FIRST_PROMPT : NEXT_PROMPT,
        base: last,
        kept,
        accept: (input) =>
            input.kind === 'point'
                ? addPoint(drawing, input.point)
                : { kind: 'done', changes: kept },
        preview: (pointer) => rubberBand(last, pointer),
    }
}

/** Each point after the first adds a separate line. Enter or Escape keeps them all as one undo step. */
export const lineCommand: Command = {
    name: 'Line',
    alias: 'L',
    start({ document }) {
        const { layers, defaults } = document
        // Document admission guarantees an unfrozen current layer.
        const layer = layers.find(({ id }) => id === defaults.layerId)!

        if (layer.locked) {
            return rejected(`The current layer "${layer.name}" is locked.`)
        }

        if (!layer.visible) {
            return rejected(`The current layer "${layer.name}" is hidden.`)
        }

        return {
            kind: 'next',
            step: pointStep({ properties: defaults, segments: [] }),
        }
    },
}
