import { describe, expect, it } from 'vitest'
import { drawCrosshair } from '../crosshair'

type Rectangle = [x: number, y: number, width: number, height: number]

describe('viewport crosshair', () => {
    it('draws one-pixel lines through the pointer across the whole viewport, on backing pixels', () => {
        const rects: Rectangle[] = []
        const context = {
            canvas: { width: 200, height: 160 },
            fillStyle: '',
            fillRect: (...rect: Rectangle) => rects.push(rect),
        }

        drawCrosshair(context as unknown as CanvasRenderingContext2D, {
            point: { x: 40.3, y: 20.7 },
            width: 100,
            height: 80,
        })

        expect(rects).toEqual([
            [40, 0, 1, 80],
            [0, 20, 100, 1],
        ])
    })
})
