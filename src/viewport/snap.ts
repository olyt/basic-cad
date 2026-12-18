import { type DrawingDocument } from '../document/model/schema'
import { type Curve, type PolylineSegment } from '../geometry/curves/curve'
import { segmentEndpoints } from '../geometry/curves/segment'
import { distance, type Vector2 } from '../geometry/math/vector'
import { segmentsOf } from './curves'
import { entitiesNear, nearestWithin, type WorldPick } from './hit-test'

/** What snapping searches: the drawing, and curves not in it yet, such as the running command's accepted segments. */
export interface SnapTargets {
    readonly document: DrawingDocument
    readonly extra: readonly Curve[]
}

/** Where a line or arc starts and ends; a line gives its stored points. */
function segmentEnds(segment: PolylineSegment): Vector2[] {
    if (segment.type === 'line') {
        return [segment.start, segment.end]
    }

    const { start, end } = segmentEndpoints(segment)

    return [start, end]
}

/** A curve's endpoints: where each of its lines and arcs starts and ends. A circle has none. */
function endpoints(curve: Curve): Vector2[] {
    return segmentsOf(curve).flatMap(segmentEnds)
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
