import { type DrawingDocument } from '../document/model/schema'
import { type Curve } from '../geometry/curves/curve'
import { distance, type Vector2 } from '../geometry/math/vector'
import { closestPoint } from '../geometry/queries/closest'
import { piecesOf } from './curves'
import { entitiesNear, nearestWithin, type WorldPick } from './hit-test'

/** The kinds of point the pointer snaps to. */
export type SnapKind = 'endpoint' | 'midpoint' | 'intersection' | 'center'

// A pixel, as the viewport snaps within 10: points this close look like one.
const SAME_SPOT = 0.1

/** What the pointer has to come near for a snap type to apply: one of its points, or the curve the point belongs to, as a circle for its center. */
export type SnapTrigger = 'point' | 'curve'

/** A kind of snap point, what triggers it, and where its exact points are on the given curves; points out of reach of the pick may be left out. */
export interface SnapType {
    readonly kind: SnapKind
    readonly trigger: SnapTrigger
    readonly points: (curves: readonly Curve[], pick: WorldPick) => Vector2[]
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

/** The pick, the curves near it and the snap types to look for on them. */
interface SnapSearch {
    readonly pick: WorldPick
    readonly curves: readonly Curve[]
    readonly types: readonly SnapType[]
}

/** A snap point found on one piece of a curve, and that piece. */
interface PieceSnap {
    readonly snap: SnapPoint
    readonly piece: Curve
}

/** The points every snap type finds on the curves, type by type in priority order. */
function snapPoints({ types, curves, pick }: SnapSearch): SnapPoint[] {
    return types.flatMap(({ kind, points }) =>
        points(curves, pick).map((point) => ({ kind, point })),
    )
}

/** The snap types with the trigger, in priority order. */
function triggeredBy(
    types: readonly SnapType[],
    trigger: SnapTrigger,
): SnapType[] {
    return types.filter((type) => type.trigger === trigger)
}

/** The snap point nearest the pick point within the tolerance, if any; on a tie the first wins. */
function nearestToPick(
    points: readonly SnapPoint[],
    pick: WorldPick,
): SnapPoint | undefined {
    return nearestWithin(points, {
        measure: ({ point }) => distance(point, pick.point),
        tolerance: pick.tolerance,
    })
}

/** Find the nearest spot before applying type priority to every point there. */
function nearestPoint(search: SnapSearch): SnapPoint | undefined {
    const { types, pick } = search
    const byType = types.map((type) => snapPoints({ ...search, types: [type] }))
    const nearest = nearestToPick(byType.flat(), pick)

    if (nearest === undefined) {
        return undefined
    }

    const onSpot = ({ point }: SnapPoint) =>
        distance(point, nearest.point) <= pick.tolerance * SAME_SPOT

    for (const points of byType) {
        if (points.includes(nearest)) {
            break
        }

        const winner = nearestToPick(points.filter(onSpot), pick)

        if (winner) {
            return winner
        }
    }

    return nearest
}

/** The curve-triggered snap point on the piece nearest the pick point within the tolerance, if any. Each piece of a polyline counts on its own. */
function touchedPiece(search: SnapSearch): SnapPoint | undefined {
    const { curves, pick } = search
    const found: PieceSnap[] = curves.flatMap(piecesOf).flatMap((piece) =>
        snapPoints({ ...search, curves: [piece] }).map((snap) => ({
            snap,
            piece,
        })),
    )

    return nearestWithin(found, {
        measure: ({ piece }) => closestPoint(piece, pick.point).distance,
        tolerance: pick.tolerance,
    })?.snap
}

/** The snap point for the pick. A point-triggered one wins: the nearest within the tolerance; on the same spot or a tie the earlier type, then the drawing's curves before the extra ones. Otherwise the curve the pointer touches gives one, the nearest curve first. Hidden and frozen layers are not snapped to; locked ones are. */
export function findSnap(
    { document, extra, types }: SnapTargets,
    pick: WorldPick,
): SnapPoint | undefined {
    const near = entitiesNear(document, pick).map(({ geometry }) => geometry)
    const curves = [...near, ...extra]

    return (
        nearestPoint({ curves, pick, types: triggeredBy(types, 'point') }) ??
        touchedPiece({ curves, pick, types: triggeredBy(types, 'curve') })
    )
}
