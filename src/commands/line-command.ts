import { type EntityProperties } from '../document/model/schema'
import { createLine } from '../geometry/curves/curve'
import { type Vector2 } from '../geometry/math/vector'
import {
    type Command,
    type CommandOutcome,
    type CommandStep,
    type DocumentChanges,
    type NewEntity,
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

/** The line properties, the accepted segments and the last point picked. */
interface LineDrawing {
    readonly properties: EntityProperties
    readonly segments: readonly NewEntity[]
    readonly last?: Vector2
}

/** Every accepted segment, which Enter and Escape both commit. */
function acceptedSegments(
    segments: readonly NewEntity[],
): DocumentChanges | undefined {
    return segments.length > 0 ? { entities: { creates: segments } } : undefined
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
        const refusal = layerRefusal(document)

        if (refusal !== undefined) {
            return refusal
        }

        return {
            kind: 'next',
            step: pointStep({ properties: document.defaults, segments: [] }),
        }
    },
}
