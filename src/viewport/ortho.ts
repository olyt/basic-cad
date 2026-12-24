import { type Vector2 } from '../geometry/math/vector'

/** The point moved straight onto the horizontal or vertical line through the base, whichever way it is farther from it; horizontal on a tie. */
export function orthoPoint(base: Vector2, point: Vector2): Vector2 {
    const across = Math.abs(point.x - base.x)
    const up = Math.abs(point.y - base.y)

    return across >= up ? { x: point.x, y: base.y } : { x: base.x, y: point.y }
}
