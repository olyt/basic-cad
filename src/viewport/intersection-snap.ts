import { type Curve } from '../geometry/curves/curve'
import { intersectCurves } from '../geometry/intersection/curve-intersection'
import { type Vector2 } from '../geometry/math/vector'
import { closestPoint } from '../geometry/queries/closest'
import { piecesOf, type Piece } from './curves'
import { type WorldPick } from './hit-test'
import { type SnapType } from './snap'

// Every pair is intersected on each pointer move, so a crowded spot has to be limited.
const MAX_PIECES = 25

// Single pieces have no joints, so there are no gaps to allow for.
const EXACT = { angularTolerance: 0, modelTolerance: { distance: 0 } }

/** The pieces the pointer touches, nearest first, up to the limit. */
function touchedPieces(
    curves: readonly Curve[],
    { point, tolerance }: WorldPick,
): Piece[] {
    return curves
        .flatMap(piecesOf)
        .map((piece) => ({ piece, away: closestPoint(piece, point).distance }))
        .filter(({ away }) => away <= tolerance)
        .sort((first, second) => first.away - second.away)
        .slice(0, MAX_PIECES)
        .map(({ piece }) => piece)
}

/** Where each two of the pieces cross or touch. Overlapping pieces give no points. */
function crossings(pieces: readonly Piece[]): Vector2[] {
    return pieces.flatMap((first, index) =>
        pieces
            .slice(index + 1)
            .flatMap(
                (second) => intersectCurves({ first, second, ...EXACT }).hits,
            )
            .map(({ point }) => point),
    )
}

/** Snaps to where lines, circles, arcs and polyline segments cross, a polyline's own segments included. */
export const intersectionSnap = {
    kind: 'intersection',
    trigger: 'point',
    points: (curves, pick) => crossings(touchedPieces(curves, pick)),
} satisfies SnapType
