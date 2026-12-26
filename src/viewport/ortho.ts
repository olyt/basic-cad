import { type Vector2 } from '../geometry/math/vector'

/** Where the pointer is, and the point to lock: the pointer's own, or the grid point it snaps to. */
export interface OrthoAim {
    readonly pointer: Vector2
    readonly target: Vector2
}

/** The target moved straight onto the horizontal or vertical line through the base, whichever way the pointer is farther from it; horizontal on a tie. */
export function orthoPoint(
    base: Vector2,
    { pointer, target }: OrthoAim,
): Vector2 {
    const across = Math.abs(pointer.x - base.x)
    const up = Math.abs(pointer.y - base.y)

    return across >= up
        ? { x: target.x, y: base.y }
        : { x: base.x, y: target.y }
}
