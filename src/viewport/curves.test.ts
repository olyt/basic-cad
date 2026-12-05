import { describe, expect, it } from 'vitest'
import { createCircle, createLine } from '../geometry/curve'
import { drawCurves } from './curves'

describe('viewport curves', () => {
    it('strokes each line through the view as one path in the given color', () => {
        const calls: unknown[][] = []
        const context = {
            lineWidth: 0,
            strokeStyle: '',
            beginPath: () => calls.push(['beginPath']),
            moveTo: (x: number, y: number) => calls.push(['moveTo', x, y]),
            lineTo: (x: number, y: number) => calls.push(['lineTo', x, y]),
            stroke: () =>
                calls.push(['stroke', context.lineWidth, context.strokeStyle]),
        }

        drawCurves(context as unknown as CanvasRenderingContext2D, {
            view: { center: { x: 10, y: 0 }, scale: 2, width: 100, height: 80 },
            curves: [
                createLine({ x: 10, y: 0 }, { x: 15, y: 10 }),
                createCircle({ x: 0, y: 0 }, 3),
                createLine({ x: 0, y: -5 }, { x: 20, y: 5 }),
            ],
            color: '#abcdef',
        })

        expect(calls).toEqual([
            ['beginPath'],
            ['moveTo', 50, 40],
            ['lineTo', 60, 20],
            ['moveTo', 30, 50],
            ['lineTo', 70, 30],
            ['stroke', 1, '#abcdef'],
        ])
    })
})
