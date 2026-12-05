import { type Curve, type Line } from '../geometry/curve'
import { worldToScreen, type View } from './view-transform'

/** Curves stroked in one color and width (1 pixel unless given) through a view. */
export interface CurveLayer {
    readonly view: View
    readonly curves: readonly Curve[]
    readonly color: string
    readonly width?: number
}

/** Whether a curve is a straight line. */
function isLine(curve: Curve): curve is Line {
    return curve.type === 'line'
}

/** Strokes the lines among the curves as one path. Arcs, circles and polylines come with CAD-090. */
export function drawCurves(
    context: CanvasRenderingContext2D,
    { view, curves, color, width = 1 }: CurveLayer,
): void {
    context.beginPath()

    for (const { start, end } of curves.filter(isLine)) {
        const from = worldToScreen(view, start)
        const to = worldToScreen(view, end)

        context.moveTo(from.x, from.y)
        context.lineTo(to.x, to.y)
    }

    context.lineWidth = width
    context.strokeStyle = color
    context.stroke()
}
