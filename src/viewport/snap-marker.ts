import { FULL_TURN } from '../geometry/math/angle'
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

/** The pixel nearest the point, so the marker's outline stays crisp. */
function nearestPixel({ x, y }: Vector2): Vector2 {
    return { x: Math.round(x), y: Math.round(y) }
}

/** Outlines a square on the point, as CAD programs mark an endpoint. */
function drawSquare(context: CanvasRenderingContext2D, point: Vector2): void {
    const half = MARKER_SIZE / 2

    context.strokeRect(point.x - half, point.y - half, MARKER_SIZE, MARKER_SIZE)
}

/** Outlines a triangle pointing up on the point, as CAD programs mark a midpoint. */
function drawTriangle(
    context: CanvasRenderingContext2D,
    { x, y }: Vector2,
): void {
    const half = MARKER_SIZE / 2

    context.beginPath()
    context.moveTo(x, y - half)
    context.lineTo(x + half, y + half)
    context.lineTo(x - half, y + half)
    context.closePath()
    context.stroke()
}

/** Draws a diagonal cross on the point, as CAD programs mark an intersection. */
function drawCross(context: CanvasRenderingContext2D, { x, y }: Vector2): void {
    const half = MARKER_SIZE / 2

    context.beginPath()
    context.moveTo(x - half, y - half)
    context.lineTo(x + half, y + half)
    context.moveTo(x + half, y - half)
    context.lineTo(x - half, y + half)
    context.stroke()
}

/** Outlines a circle on the point, as CAD programs mark a center. */
function drawCircle(
    context: CanvasRenderingContext2D,
    { x, y }: Vector2,
): void {
    context.beginPath()
    context.arc(x, y, MARKER_SIZE / 2, 0, FULL_TURN)
    context.stroke()
}

/** The shape that marks each kind of snap point. */
const SHAPES: Record<
    SnapKind,
    (context: CanvasRenderingContext2D, point: Vector2) => void
> = {
    endpoint: drawSquare,
    midpoint: drawTriangle,
    intersection: drawCross,
    center: drawCircle,
}

/** Draws the marker of the snap point's kind on the pixel nearest it. */
export function drawSnapMarker(
    context: CanvasRenderingContext2D,
    { kind, point }: SnapMarker,
): void {
    context.lineWidth = MARKER_LINE_WIDTH
    context.strokeStyle = MARKER_COLOR
    SHAPES[kind](context, nearestPixel(point))
}
