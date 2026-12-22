import { type Curve, type PolylineSegment } from '../geometry/curves/curve'
import { segmentEndpoints } from '../geometry/curves/segment'
import { type Vector2 } from '../geometry/math/vector'
import { segmentsOf } from './curves'
import { type SnapType } from './snap'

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

/** Snaps to where lines, arcs and polyline segments start and end. */
export const endpointSnap = {
    kind: 'endpoint',
    trigger: 'point',
    points: (curves) => curves.flatMap(endpoints),
} satisfies SnapType
