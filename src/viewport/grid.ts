const GRID_SPACING = 32
const GRID_COLOR = '#2d3a48'
const X_AXIS_COLOR = '#a06667'
const Y_AXIS_COLOR = '#629581'

interface ViewportSize {
    readonly width: number
    readonly height: number
}

// A one-CSS-pixel line covers whole backing pixels even at fractional display scales.
function linePlacement(size: number, backingSize: number) {
    const scale = backingSize / size
    const pixels = Math.max(1, Math.round(scale))

    return {
        width: pixels / scale,
        edge: (center: number) =>
            Math.round(center * scale - pixels / 2) / scale,
    }
}

export function drawGrid(
    context: CanvasRenderingContext2D,
    { width, height }: ViewportSize,
): void {
    if (width <= 0 || height <= 0) {
        return
    }

    const x = linePlacement(width, context.canvas.width)
    const y = linePlacement(height, context.canvas.height)
    const originX = width / 2
    const originY = height / 2

    context.fillStyle = GRID_COLOR

    for (
        let center = originX % GRID_SPACING;
        center < width;
        center += GRID_SPACING
    ) {
        context.fillRect(x.edge(center), 0, x.width, height)
    }

    for (
        let center = originY % GRID_SPACING;
        center < height;
        center += GRID_SPACING
    ) {
        context.fillRect(0, y.edge(center), width, y.width)
    }

    context.fillStyle = X_AXIS_COLOR
    context.fillRect(0, y.edge(originY), width, y.width)
    context.fillStyle = Y_AXIS_COLOR
    context.fillRect(x.edge(originX), 0, x.width, height)
}
