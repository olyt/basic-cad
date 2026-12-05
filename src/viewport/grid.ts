import { worldToScreen, type View } from './view-transform'

const MIN_GRID_SPACING = 32
const GRID_COLOR = '#2d3a48'
const X_AXIS_COLOR = '#a06667'
const Y_AXIS_COLOR = '#629581'

interface LineRun {
    readonly spacing: number
    readonly length: number
}

/** Width and edge for a one-CSS-pixel line that covers whole backing pixels, even at fractional display scales. */
export function linePlacement(size: number, backingSize: number) {
    const scale = backingSize / size
    const pixels = Math.max(1, Math.round(scale))

    return {
        width: pixels / scale,
        edge: (center: number) =>
            Math.round(center * scale - pixels / 2) / scale,
    }
}

/** The smallest 1, 2 or 5 × 10ⁿ drawing-unit step whose grid lines are at least 32 CSS pixels apart. */
export function gridStep(scale: number): number {
    const smallest = MIN_GRID_SPACING / scale
    const decade = 10 ** Math.floor(Math.log10(smallest))
    const steps = [1, 2, 5].map((multiple) => multiple * decade)

    return steps.find((step) => step >= smallest) ?? 10 * decade
}

/** Positions of the lines through the origin, a spacing apart, that fall on the screen. */
function lineCenters(origin: number, { spacing, length }: LineRun): number[] {
    const first = ((origin % spacing) + spacing) % spacing
    const count = Math.max(0, Math.ceil((length - first) / spacing))

    return Array.from({ length: count }, (_, index) => first + index * spacing)
}

/** Draws the grid at the zoom level's step, then the X and Y axes through the world origin. */
export function drawGrid(context: CanvasRenderingContext2D, view: View): void {
    const { width, height, scale } = view

    if (width <= 0 || height <= 0) {
        return
    }

    const x = linePlacement(width, context.canvas.width)
    const y = linePlacement(height, context.canvas.height)
    const spacing = gridStep(scale) * scale
    const origin = worldToScreen(view, { x: 0, y: 0 })

    context.fillStyle = GRID_COLOR

    for (const center of lineCenters(origin.x, { spacing, length: width })) {
        context.fillRect(x.edge(center), 0, x.width, height)
    }

    for (const center of lineCenters(origin.y, { spacing, length: height })) {
        context.fillRect(0, y.edge(center), width, y.width)
    }

    context.fillStyle = X_AXIS_COLOR
    context.fillRect(0, y.edge(origin.y), width, y.width)
    context.fillStyle = Y_AXIS_COLOR
    context.fillRect(x.edge(origin.x), 0, x.width, height)
}
