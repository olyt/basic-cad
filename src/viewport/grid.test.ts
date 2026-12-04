import { describe, expect, it } from 'vitest'
import { drawGrid } from './grid'

type Size = { width: number; height: number }
type Rectangle = [x: number, y: number, width: number, height: number]

function paint(size: Size, backing = size) {
    const fills: { color: string; rect: Rectangle }[] = []
    const context = {
        canvas: backing,
        fillStyle: '',
        fillRect(...rect: Rectangle) {
            fills.push({ color: this.fillStyle, rect })
        },
    }

    drawGrid(context as unknown as CanvasRenderingContext2D, size)

    return fills
}

describe('viewport grid', () => {
    it('places the grid at 32-pixel intervals through the centered axes', () => {
        const fills = paint(
            { width: 85, height: 79 },
            { width: 170, height: 158 },
        )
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

    it('aligns lines to backing pixels after independently rounded high-DPI sizing', () => {
        const size = { width: 100, height: 81 }
        const backing = { width: 125, height: 101 }
        const fills = paint(size, backing)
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
