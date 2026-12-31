import {
    type DrawingDocument,
    type EntityProperties,
} from '../document/model/schema'
import { type Line } from '../geometry/curves/curve'
import { createPolyline } from '../geometry/curves/polyline'
import { numbersEqual, type ModelTolerance } from '../geometry/math/tolerance'
import { type Vector2 } from '../geometry/math/vector'
import {
    type Command,
    type CommandOutcome,
    type CommandStep,
    type DocumentChanges,
} from './command'
import {
    layerRefusal,
    LIMITS_MESSAGE,
    rejected,
    withinLimits,
} from './drawing-rules'

const FIRST_PROMPT = 'Specify first corner:'
const OPPOSITE_PROMPT = 'Specify opposite corner:'
const FLAT_MESSAGE = 'The corners must differ in both X and Y.'

/** The new entity's properties, the drawing's tolerance and the first corner. */
interface RectangleDrawing {
    readonly properties: EntityProperties
    readonly tolerance: ModelTolerance
    readonly first: Vector2
}

/** Whether the corners are level or in line, within tolerance, so there is no rectangle between them. */
function isFlat(
    { first, tolerance }: RectangleDrawing,
    opposite: Vector2,
): boolean {
    return (
        numbersEqual(first.x, opposite.x, tolerance) ||
        numbersEqual(first.y, opposite.y, tolerance)
    )
}

/** The four sides in order, along X from the first corner and around back to it. */
function sidesBetween(first: Vector2, opposite: Vector2): Line[] {
    const corners = [
        first,
        { x: opposite.x, y: first.y },
        opposite,
        { x: first.x, y: opposite.y },
    ]

    return corners.map((start, index) => ({
        type: 'line',
        start,
        end: corners[(index + 1) % corners.length]!,
    }))
}

/** The rectangle as one closed polyline. */
function rectangleChanges(
    { properties, tolerance, first }: RectangleDrawing,
    opposite: Vector2,
): DocumentChanges {
    const segments = sidesBetween(first, opposite)
    const geometry = createPolyline({ segments, closed: true }, tolerance)

    return { entities: { creates: [{ ...properties, geometry }] } }
}

/** Accepts the first corner. */
function addFirstCorner(
    { defaults, modelTolerance }: DrawingDocument,
    first: Vector2,
): CommandOutcome {
    if (!withinLimits(first)) {
        return rejected(LIMITS_MESSAGE)
    }

    const drawing = { properties: defaults, tolerance: modelTolerance, first }

    return { kind: 'next', step: oppositeCornerStep(drawing) }
}

/** Accepts the opposite corner, which completes the rectangle. */
function addOppositeCorner(
    drawing: RectangleDrawing,
    opposite: Vector2,
): CommandOutcome {
    if (!withinLimits(opposite)) {
        return rejected(LIMITS_MESSAGE)
    }

    if (isFlat(drawing, opposite)) {
        return rejected(FLAT_MESSAGE)
    }

    return { kind: 'done', changes: rectangleChanges(drawing, opposite) }
}

/** The step that asks for the first corner. */
function firstCornerStep(document: DrawingDocument): CommandStep {
    return {
        prompt: FIRST_PROMPT,
        accept: (input) =>
            input.kind === 'point'
                ? addFirstCorner(document, input.point)
                : { kind: 'done' },
    }
}

/** The step that asks for the opposite corner. */
function oppositeCornerStep(drawing: RectangleDrawing): CommandStep {
    // No `base`: ortho would lock the pointer to an axis and flatten the rectangle.
    return {
        prompt: OPPOSITE_PROMPT,
        accept: (input) =>
            input.kind === 'point'
                ? addOppositeCorner(drawing, input.point)
                : { kind: 'done' },
        preview: (pointer) =>
            isFlat(drawing, pointer)
                ? []
                : sidesBetween(drawing.first, pointer),
    }
}

/** Two opposite corners make one closed polyline with sides along X and Y. Enter or Escape before the second corner draws nothing. */
export const rectangleCommand: Command = {
    name: 'Rectangle',
    alias: 'REC',
    start: ({ document }) =>
        layerRefusal(document) ?? {
            kind: 'next',
            step: firstCornerStep(document),
        },
}
