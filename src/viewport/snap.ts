import { type DrawingDocument } from '../document/model/schema'
import { type Curve } from '../geometry/curves/curve'
import { distance, type Vector2 } from '../geometry/math/vector'
import { entitiesNear, nearestWithin, type WorldPick } from './hit-test'

/** The kinds of point the pointer snaps to. */
export type SnapKind = 'endpoint'

/** A kind of snap point, and where its exact points are on the curves near the pointer, in the curves' order. */
export interface SnapType {
    readonly kind: SnapKind
    readonly points: (curves: readonly Curve[]) => Vector2[]
}

/** An exact point the pointer snaps to, and its kind. */
export interface SnapPoint {
    readonly kind: SnapKind
    readonly point: Vector2
}

/** What snapping searches: the drawing, curves not in it yet such as the running command's accepted segments, and the snap types that are on, in priority order. */
export interface SnapTargets {
    readonly document: DrawingDocument
    readonly extra: readonly Curve[]
    readonly types: readonly SnapType[]
}

/** The points every snap type finds on the curves, type by type in priority order. */
function snapPoints(
    types: readonly SnapType[],
    curves: readonly Curve[],
): SnapPoint[] {
    return types.flatMap(({ kind, points }) =>
        points(curves).map((point) => ({ kind, point })),
    )
}

/** The snap point nearest the pick point within the tolerance, if any. On a tie the earlier snap type wins, then the drawing's curves before the extra ones. Hidden and frozen layers are not snapped to; locked ones are. */
export function findSnap(
    { document, extra, types }: SnapTargets,
    pick: WorldPick,
): SnapPoint | undefined {
    const near = entitiesNear(document, pick).map(({ geometry }) => geometry)

    return nearestWithin(snapPoints(types, [...near, ...extra]), {
        measure: ({ point }) => distance(point, pick.point),
        tolerance: pick.tolerance,
    })
}
