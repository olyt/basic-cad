import { type Vector2 } from '../geometry/math/vector'

const MARKER_COLOR = '#f2c94c'
const MARKER_SIZE = 10
const MARKER_LINE_WIDTH = 2

/** Outlines a square on the snapped point, given in CSS pixels, as CAD programs mark an endpoint. */
export function drawSnapMarker(
    context: CanvasRenderingContext2D,
    point: Vector2,
): void {
    const half = MARKER_SIZE / 2

    context.lineWidth = MARKER_LINE_WIDTH
    context.strokeStyle = MARKER_COLOR
    context.strokeRect(
        Math.round(point.x) - half,
        Math.round(point.y) - half,
        MARKER_SIZE,
        MARKER_SIZE,
    )
}
