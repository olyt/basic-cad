import { type Vector2 } from '../geometry/math/vector'
import { linePlacement } from './grid'
import { type ViewportSize } from './view-transform'

const CROSSHAIR_COLOR = '#dce5ee'

export interface Crosshair extends ViewportSize {
    readonly point: Vector2
}

/** Draws full-width horizontal and vertical lines through the pointer. */
export function drawCrosshair(
    context: CanvasRenderingContext2D,
    { point, width, height }: Crosshair,
): void {
    const x = linePlacement(width, context.canvas.width)
    const y = linePlacement(height, context.canvas.height)

    context.fillStyle = CROSSHAIR_COLOR
    context.fillRect(x.edge(point.x), 0, x.width, height)
    context.fillRect(0, y.edge(point.y), width, y.width)
}
