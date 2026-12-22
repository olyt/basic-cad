import { FULL_TURN } from '../geometry/math/angle'
import {
    type Arc,
    type Circle,
    type Curve,
    type PolylineSegment,
} from '../geometry/curves/curve'
import { type Vector2 } from '../geometry/math/vector'
import { worldToScreen, type View } from './view-transform'

/** A curve in one piece: a circle, or a line or arc on its own or in a polyline. */
export type Piece = Circle | PolylineSegment

/** Curves stroked in one color and width (1 pixel unless given) through a view. */
export interface CurveLayer {
    readonly view: View
    readonly curves: readonly Curve[]
    readonly color: string
    readonly width?: number
}

/** A curve and the CSS color it is drawn in. */
export interface InkedCurve {
    readonly curve: Curve
    readonly color: string
}

/** Curves stroked in their own colors through a view. */
export interface InkedLayer {
    readonly view: View
    readonly curves: readonly InkedCurve[]
}

/** A 2D context drawing through a view. */
interface Pen {
    readonly context: CanvasRenderingContext2D
    readonly view: View
}

/** A curve's lines and arcs, in order; a circle has none. */
export function segmentsOf(curve: Curve): readonly PolylineSegment[] {
    if (curve.type === 'circle') {
        return []
    }

    return curve.type === 'polyline' ? curve.segments : [curve]
}

/** A curve's pieces: a circle whole, otherwise its lines and arcs in order. */
export function piecesOf(curve: Curve): readonly Piece[] {
    return curve.type === 'circle' ? [curve] : segmentsOf(curve)
}

/** Where a line or arc starts on the screen. */
function screenStart({ view }: Pen, segment: PolylineSegment): Vector2 {
    if (segment.type === 'line') {
        return worldToScreen(view, segment.start)
    }

    const center = worldToScreen(view, segment.center)
    const radius = segment.radius * view.scale

    // The screen's y points down, so angles turn the other way.
    return {
        x: center.x + radius * Math.cos(-segment.startAngle),
        y: center.y + radius * Math.sin(-segment.startAngle),
    }
}

/** Adds an exact arc to the path, joined to where the path is. */
function addArc({ context, view }: Pen, arc: Arc): void {
    const center = worldToScreen(view, arc.center)
    const start = -arc.startAngle

    context.arc(
        center.x,
        center.y,
        arc.radius * view.scale,
        start,
        start - arc.sweep,
        arc.sweep > 0,
    )
}

/** Continues the path along a line or arc from its start. */
function extend(pen: Pen, segment: PolylineSegment): void {
    if (segment.type === 'arc') {
        addArc(pen, segment)

        return
    }

    const end = worldToScreen(pen.view, segment.end)

    pen.context.lineTo(end.x, end.y)
}

/** Adds an exact circle to the path as its own piece. */
function addCircle({ context, view }: Pen, circle: Circle): void {
    const center = worldToScreen(view, circle.center)
    const radius = circle.radius * view.scale

    context.moveTo(center.x + radius, center.y)
    context.arc(center.x, center.y, radius, 0, FULL_TURN)
}

/** Adds a curve's exact shape to the path as its own piece. */
function trace(pen: Pen, curve: Curve): void {
    if (curve.type === 'circle') {
        addCircle(pen, curve)

        return
    }

    const segments = segmentsOf(curve)
    const [first] = segments

    if (first === undefined) {
        return
    }

    const start = screenStart(pen, first)

    pen.context.moveTo(start.x, start.y)
    segments.forEach((segment) => extend(pen, segment))
}

/** Strokes the curves as one path of exact lines and arcs. */
export function drawCurves(
    context: CanvasRenderingContext2D,
    { view, curves, color, width = 1 }: CurveLayer,
): void {
    const pen = { context, view }

    context.beginPath()
    curves.forEach((curve) => trace(pen, curve))
    context.lineWidth = width
    context.strokeStyle = color
    context.stroke()
}

/** The curves grouped by color, in order of first appearance. */
function byColor(curves: readonly InkedCurve[]): Map<string, Curve[]> {
    const groups = new Map<string, Curve[]>()

    for (const { curve, color } of curves) {
        const group = groups.get(color)

        if (group === undefined) {
            groups.set(color, [curve])
        } else {
            group.push(curve)
        }
    }

    return groups
}

/** Strokes the curves in their own colors, one path per color. */
export function drawInkedCurves(
    context: CanvasRenderingContext2D,
    { view, curves }: InkedLayer,
): void {
    for (const [color, group] of byColor(curves)) {
        drawCurves(context, { view, curves: group, color })
    }
}
