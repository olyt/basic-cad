import { describe, expect, it } from 'vitest'
import {
    createArc,
    createCircle,
    createLine,
} from '../../geometry/curves/curve'
import { createPolyline } from '../../geometry/curves/polyline'
import { drawCurves, drawInkedCurves } from '../curves'

// World (x, y) lands at (50 + 2(x - 10), 40 - 2y) on the screen.
const view = { center: { x: 10, y: 0 }, scale: 2, width: 100, height: 80 }
const QUARTER = Math.PI / 2

/** A 2D context that records path and stroke calls, with the stroke width and color at each stroke. */
function recordingContext() {
    const calls: unknown[][] = []
    const context = {
        lineWidth: 0,
        strokeStyle: '',
        beginPath: () => calls.push(['beginPath']),
        moveTo: (x: number, y: number) => calls.push(['moveTo', x, y]),
        lineTo: (x: number, y: number) => calls.push(['lineTo', x, y]),
        arc: (...args: unknown[]) => calls.push(['arc', ...args]),
        stroke: () =>
            calls.push(['stroke', context.lineWidth, context.strokeStyle]),
    }

    return { context: context as unknown as CanvasRenderingContext2D, calls }
}

/** A number rounded to nine places, with -0 as 0, so trigonometry compares exactly. */
function round(value: unknown): unknown {
    return typeof value === 'number' ? Math.round(value * 1e9) / 1e9 + 0 : value
}

/** The calls with their numbers rounded. */
function rounded(calls: readonly unknown[][]): unknown[][] {
    return calls.map((call) => call.map(round))
}

describe('viewport curves', () => {
    it('strokes lines through the view as one 1-pixel path in the given color', () => {
        const { context, calls } = recordingContext()

        drawCurves(context, {
            view,
            curves: [
                createLine({ x: 10, y: 0 }, { x: 15, y: 10 }),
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

    it('strokes with the given width', () => {
        const { context, calls } = recordingContext()

        drawCurves(context, {
            view,
            curves: [createLine({ x: 10, y: 0 }, { x: 15, y: 10 })],
            color: '#123456',
            width: 3,
        })

        expect(calls.at(-1)).toEqual(['stroke', 3, '#123456'])
    })

    it('draws circles and arcs exactly, turning the way they do in the drawing', () => {
        const { context, calls } = recordingContext()

        drawCurves(context, {
            view,
            curves: [
                createCircle({ x: 10, y: 0 }, 3),
                createArc({
                    center: { x: 10, y: 0 },
                    radius: 5,
                    startAngle: 0,
                    sweep: QUARTER,
                }),
                createArc({
                    center: { x: 10, y: 0 },
                    radius: 5,
                    startAngle: QUARTER,
                    sweep: -QUARTER,
                }),
            ],
            color: '#abcdef',
        })

        expect(rounded(calls)).toEqual(
            rounded([
                ['beginPath'],
                ['moveTo', 56, 40],
                ['arc', 50, 40, 6, 0, 2 * Math.PI],
                ['moveTo', 60, 40],
                ['arc', 50, 40, 10, 0, -QUARTER, true],
                ['moveTo', 50, 30],
                ['arc', 50, 40, 10, -QUARTER, 0, false],
                ['stroke', 1, '#abcdef'],
            ]),
        )
    })

    it('draws a bulged polyline as one connected run of its lines and arcs', () => {
        const { context, calls } = recordingContext()
        const polyline = createPolyline(
            {
                segments: [
                    createLine({ x: 0, y: 0 }, { x: 10, y: 0 }),
                    createArc({
                        center: { x: 10, y: 5 },
                        radius: 5,
                        startAngle: -QUARTER,
                        sweep: Math.PI,
                    }),
                    createLine({ x: 10, y: 10 }, { x: 0, y: 0 }),
                ],
                closed: true,
            },
            { distance: 1e-9 },
        )

        drawCurves(context, { view, curves: [polyline], color: '#abcdef' })

        expect(rounded(calls)).toEqual(
            rounded([
                ['beginPath'],
                ['moveTo', 30, 40],
                ['lineTo', 50, 40],
                ['arc', 50, 30, 10, -(3 * QUARTER), -(5 * QUARTER), true],
                ['lineTo', 30, 40],
                ['stroke', 1, '#abcdef'],
            ]),
        )
    })

    it('strokes curves in their own colors, one path per color in order of first use', () => {
        const { context, calls } = recordingContext()
        const first = createLine({ x: 10, y: 0 }, { x: 15, y: 10 })
        const second = createLine({ x: 0, y: -5 }, { x: 20, y: 5 })

        drawInkedCurves(context, {
            view,
            curves: [
                { curve: first, color: '#ff0000' },
                { curve: second, color: '#00ff00' },
                { curve: second, color: '#ff0000' },
            ],
        })

        expect(calls).toEqual([
            ['beginPath'],
            ['moveTo', 50, 40],
            ['lineTo', 60, 20],
            ['moveTo', 30, 50],
            ['lineTo', 70, 30],
            ['stroke', 1, '#ff0000'],
            ['beginPath'],
            ['moveTo', 30, 50],
            ['lineTo', 70, 30],
            ['stroke', 1, '#00ff00'],
        ])
    })
})
