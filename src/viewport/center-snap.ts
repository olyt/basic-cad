import { type Vector2 } from '../geometry/math/vector'
import { piecesOf, type Piece } from './curves'
import { type SnapType } from './snap'

/** A circle's or arc's stored center; a line has none. */
function pieceCenter(piece: Piece): Vector2[] {
    return piece.type === 'line' ? [] : [piece.center]
}

/** Snaps to the center of a circle, an arc or a polyline's arc segment when the pointer touches it. */
export const centerSnap = {
    kind: 'center',
    trigger: 'curve',
    points: (curves) => curves.flatMap(piecesOf).flatMap(pieceCenter),
} satisfies SnapType
