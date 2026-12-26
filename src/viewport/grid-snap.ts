import { type Vector2 } from '../geometry/math/vector'

/** How far apart grid snap points are, in drawing units, at every zoom. */
export const GRID_SNAP_SPACING = 10

/** The multiple of the spacing nearest the coordinate. */
function nearestMultiple(coordinate: number): number {
    // Adding 0 turns -0 into 0.
    return Math.round(coordinate / GRID_SNAP_SPACING) * GRID_SNAP_SPACING + 0
}

/** The grid snap point nearest the point. */
export function gridPoint({ x, y }: Vector2): Vector2 {
    return { x: nearestMultiple(x), y: nearestMultiple(y) }
}
