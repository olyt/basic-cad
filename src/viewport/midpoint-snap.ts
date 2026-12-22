import { type PolylineSegment } from '../geometry/curves/curve'
import { type Vector2 } from '../geometry/math/vector'
import { evaluateCurve } from '../geometry/queries/evaluation'
import { segmentsOf } from './curves'
import { type SnapType } from './snap'

/** The point halfway along a line or arc. */
function segmentMidpoint(segment: PolylineSegment): Vector2 {
    return evaluateCurve(segment, { parameter: 0.5 }).point
}

/** Snaps to the middle of lines, arcs and each polyline segment. */
export const midpointSnap = {
    kind: 'midpoint',
    trigger: 'point',
    points: (curves) => curves.flatMap(segmentsOf).map(segmentMidpoint),
} satisfies SnapType
