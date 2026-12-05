import { type DrawingDocument } from '../document/schema'
import { curveBounds, type BoundingBox } from '../geometry/bounds'
import { type Curve } from '../geometry/curve'
import { isShown } from './hit-test'

/** The smallest box holding both boxes. */
function union(first: BoundingBox, second: BoundingBox): BoundingBox {
    return {
        min: {
            x: Math.min(first.min.x, second.min.x),
            y: Math.min(first.min.y, second.min.y),
        },
        max: {
            x: Math.max(first.max.x, second.max.x),
            y: Math.max(first.max.y, second.max.y),
        },
    }
}

/** The box around the drawing's entities on shown layers and the extra curves, or undefined when there are none. */
export function visibleExtents(
    document: DrawingDocument,
    extra: readonly Curve[],
): BoundingBox | undefined {
    const shown = new Set(document.layers.filter(isShown).map(({ id }) => id))
    const drawn = document.entities
        .filter(({ layerId }) => shown.has(layerId))
        .map(({ geometry }) => geometry)
    const boxes = [...drawn, ...extra].map(curveBounds)

    return boxes.length === 0 ? undefined : boxes.reduce(union)
}
