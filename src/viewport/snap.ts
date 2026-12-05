import { type DrawingDocument } from '../document/schema'
import { type Curve } from '../geometry/curve'
import { distance, type Vector2 } from '../geometry/vector'
import { entitiesNear, nearestWithin, type WorldPick } from './hit-test'

/** What snapping searches: the drawing, and curves not in it yet, such as the running command's accepted segments. */
export interface SnapTargets {
    readonly document: DrawingDocument
    readonly extra: readonly Curve[]
}

/** A curve's endpoints: a line's start and end. Arcs and polylines join with CAD-090. */
function endpoints(curve: Curve): readonly Vector2[] {
    return curve.type === 'line' ? [curve.start, curve.end] : []
}

/** The exact endpoint nearest the pick point within the tolerance, if any. On a tie the first wins, the drawing's curves before the extra ones. Hidden and frozen layers are not snapped to. */
export function snapToEndpoint(
    { document, extra }: SnapTargets,
    pick: WorldPick,
): Vector2 | undefined {
    const near = entitiesNear(document, pick).map(({ geometry }) => geometry)

    return nearestWithin([...near, ...extra].flatMap(endpoints), {
        measure: (point) => distance(point, pick.point),
        tolerance: pick.tolerance,
    })
}
