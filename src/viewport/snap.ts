import { type DrawingDocument } from '../document/model/schema'
import { type Curve } from '../geometry/curves/curve'
import { distance, type Vector2 } from '../geometry/math/vector'
import { closestPoint } from '../geometry/queries/closest'
import { piecesOf } from './curves'
import { entitiesNear, nearestWithin, type WorldPick } from './hit-test'

/** The kinds of point the pointer snaps to. */
export type SnapKind = 'endpoint' | 'midpoint' | 'center'

/** What the pointer has to come near for a snap type to apply: one of its points, or the curve the point belongs to, as a circle for its center. */
export type SnapTrigger = 'point' | 'curve'

/** A kind of snap point, what triggers it, and where its exact points are on the given curves, in the curves' order. */
export interface SnapType {
    readonly kind: SnapKind
    readonly trigger: SnapTrigger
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

/** The curves near the pointer and the snap types to look for on them. */
interface SnapSearch {
    readonly curves: readonly Curve[]
    readonly types: readonly SnapType[]
}

/** A snap point found on one piece of a curve, and that piece. */
interface PieceSnap {
    readonly snap: SnapPoint
    readonly piece: Curve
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

/** The snap types with the trigger, in priority order. */
function triggeredBy(
    types: readonly SnapType[],
    trigger: SnapTrigger,
): SnapType[] {
    return types.filter((type) => type.trigger === trigger)
}

/** The point-triggered snap point nearest the pick point within the tolerance, if any. */
function nearestPoint(
    { curves, types }: SnapSearch,
    pick: WorldPick,
): SnapPoint | undefined {
    return nearestWithin(snapPoints(types, curves), {
        measure: ({ point }) => distance(point, pick.point),
        tolerance: pick.tolerance,
    })
}

/** The curve-triggered snap point on the piece nearest the pick point within the tolerance, if any. Each piece of a polyline counts on its own. */
function touchedPiece(
    { curves, types }: SnapSearch,
    pick: WorldPick,
): SnapPoint | undefined {
    const found: PieceSnap[] = curves
        .flatMap(piecesOf)
        .flatMap((piece) =>
            snapPoints(types, [piece]).map((snap) => ({ snap, piece })),
        )

    return nearestWithin(found, {
        measure: ({ piece }) => closestPoint(piece, pick.point).distance,
        tolerance: pick.tolerance,
    })?.snap
}

/** The snap point for the pick. A point-triggered one wins: the nearest within the tolerance, on a tie the earlier type, then the drawing's curves before the extra ones. Otherwise the curve the pointer touches gives one, the nearest curve first. Hidden and frozen layers are not snapped to; locked ones are. */
export function findSnap(
    { document, extra, types }: SnapTargets,
    pick: WorldPick,
): SnapPoint | undefined {
    const near = entitiesNear(document, pick).map(({ geometry }) => geometry)
    const curves = [...near, ...extra]

    return (
        nearestPoint({ curves, types: triggeredBy(types, 'point') }, pick) ??
        touchedPiece({ curves, types: triggeredBy(types, 'curve') }, pick)
    )
}
