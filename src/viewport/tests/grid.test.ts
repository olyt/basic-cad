import { describe, expect, it } from 'vitest'
import { drawGrid, gridStep } from '../grid'
import { type View } from '../view-transform'

type Size = { width: number; height: number }
type Rectangle = [x: number, y: number, width: number, height: number]

/** At 16 pixels per unit the grid step is 2 units, so lines are 32 pixels apart. */
function viewAt(size: Size, center = { x: 0, y: 0 }): View {
    return { center, scale: 16, ...size }
}

function paint(view: View, backing: Size = view) {
    const fills: { color: string; rect: Rectangle }[] = []
    const context = {
        canvas: backing,
        fillStyle: '',
        fillRect(...rect: Rectangle) {
            fills.push({ color: this.fillStyle, rect })
        },
    }

    drawGrid(context as unknown as CanvasRenderingContext2D, view)

    return fills
}

describe('viewport grid', () => {
    it('places the grid at 32-pixel intervals through the centered axes', () => {
        const fills = paint(viewAt({ width: 85, height: 79 }), {
            width: 170,
            height: 158,
        })
        const grid = fills.slice(0, -2)
        const axes = fills.slice(-2)

        expect(grid.map(({ rect }) => rect)).toEqual([
            [10, 0, 1, 79],
            [42, 0, 1, 79],
            [74, 0, 1, 79],
            [0, 7, 85, 1],
            [0, 39, 85, 1],
            [0, 71, 85, 1],
        ])
        expect(axes.map(({ rect }) => rect)).toEqual([
            [0, 39, 85, 1],
            [42, 0, 1, 79],
        ])
        expect(new Set(grid.map(({ color }) => color)).size).toBe(1)
        expect(new Set(fills.map(({ color }) => color)).size).toBe(3)
    })

    it('moves the grid and axes with the view, world Y up', () => {
        const fills = paint(viewAt({ width: 85, height: 79 }, { x: 1, y: 1 }))

        expect(fills.map(({ rect }) => rect)).toEqual([
            [26, 0, 1, 79],
            [58, 0, 1, 79],
            [0, 23, 85, 1],
            [0, 55, 85, 1],
            [0, 55, 85, 1],
            [26, 0, 1, 79],
        ])
    })

    it('keeps grid lines on world multiples when the origin is off screen', () => {
        const fills = paint(viewAt({ width: 85, height: 79 }, { x: 5, y: 0 }))
        const columns = fills.filter(({ rect }) => rect[3] === 79)

        expect(columns.map(({ rect }) => rect[0])).toEqual([26, 58, -38])
    })

    it.each([
        [16, 2],
        [1, 50],
        [0.01, 5_000],
        [1e6, 5e-5],
        [1e-9, 5e10],
    ])('uses a %s pixels-per-unit grid step of %s units', (scale, step) => {
        expect(gridStep(scale) / step).toBeCloseTo(1, 12)
    })

    it('adapts the grid step so lines stay 32 to 80 pixels apart at any zoom', () => {
        for (let exponent = -12; exponent <= 9; exponent += 0.01) {
            const scale = 10 ** exponent
            const step = gridStep(scale)
            const leading = step / 10 ** Math.floor(Math.log10(step) + 1e-9)

            expect(step * scale).toBeGreaterThanOrEqual(32 * (1 - 1e-12))
            expect(step * scale).toBeLessThanOrEqual(80)
            expect(
                [1, 2, 5].some((digit) => Math.abs(leading - digit) < 1e-9),
            ).toBe(true)
        }
    })

    it('aligns lines to backing pixels after independently rounded high-DPI sizing', () => {
        const size = { width: 100, height: 81 }
        const backing = { width: 125, height: 101 }
        const fills = paint(viewAt(size), backing)
        const scaleX = backing.width / size.width
        const scaleY = backing.height / size.height

        for (const {
            rect: [x, y, width, height],
        } of fills) {
            const edges = [
                x * scaleX,
                (x + width) * scaleX,
                y * scaleY,
                (y + height) * scaleY,
            ]

            for (const edge of edges) {
                expect(edge).toBeCloseTo(Math.round(edge), 10)
            }
        }
    })
})
