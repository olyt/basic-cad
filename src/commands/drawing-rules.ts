import { type DrawingDocument } from '../document/model/schema'
import { MAX_COORDINATE, type Line } from '../geometry/curves/curve'
import { type Vector2 } from '../geometry/math/vector'
import { type CommandOutcome } from './command'

export const FIRST_PROMPT = 'Specify first point:'
export const NEXT_PROMPT = 'Specify next point:'
export const LIMITS_MESSAGE = `Points must be within ±${MAX_COORDINATE.toExponential()} drawing units.`
export const SAME_POINT_MESSAGE =
    'The next point must differ from the last one.'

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

/** Refuses to draw on a locked or hidden current layer. */
export function layerRefusal({
    layers,
    defaults,
}: DrawingDocument): CommandOutcome | undefined {
    // Document admission guarantees an unfrozen current layer.
    const layer = layers.find(({ id }) => id === defaults.layerId)!

    if (layer.locked) {
        return rejected(`The current layer "${layer.name}" is locked.`)
    }

    if (!layer.visible) {
        return rejected(`The current layer "${layer.name}" is hidden.`)
    }

    return undefined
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
