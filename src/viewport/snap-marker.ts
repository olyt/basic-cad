import { type Vector2 } from '../geometry/math/vector'
import { type SnapKind } from './snap'

const MARKER_COLOR = '#f2c94c'
const MARKER_SIZE = 10
const MARKER_LINE_WIDTH = 2

/** Where a snap marker goes, in CSS pixels, and the kind of point it marks. */
export interface SnapMarker {
    readonly kind: SnapKind
    readonly point: Vector2
}

/** Outlines a square on the point, as CAD programs mark an endpoint. */
function drawSquare(context: CanvasRenderingContext2D, point: Vector2): void {
    const half = MARKER_SIZE / 2

    context.strokeRect(
        Math.round(point.x) - half,
        Math.round(point.y) - half,
        MARKER_SIZE,
        MARKER_SIZE,
    )
}

/** The shape that marks each kind of snap point. */
const SHAPES: Record<
    SnapKind,
    (context: CanvasRenderingContext2D, point: Vector2) => void
> = {
    endpoint: drawSquare,
}

/** Outlines the marker of the snap point's kind on it. */
export function drawSnapMarker(
    context: CanvasRenderingContext2D,
    { kind, point }: SnapMarker,
): void {
    context.lineWidth = MARKER_LINE_WIDTH
    context.strokeStyle = MARKER_COLOR
    SHAPES[kind](context, point)
}
