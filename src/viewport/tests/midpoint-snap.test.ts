import { describe, expect, it } from 'vitest'
import {
    createArc,
    createCircle,
    createLine,
} from '../../geometry/curves/curve'
import { createPolyline } from '../../geometry/curves/polyline'
import { midpointSnap } from '../midpoint-snap'

describe('midpoint snap type', () => {
    it('finds the middle of each line, in the curves’ order', () => {
        const first = createLine({ x: 0, y: 0 }, { x: 10, y: 0 })
        const second = createLine({ x: -3, y: 1 }, { x: 1, y: 7 })

        expect(midpointSnap.points([first, second])).toEqual([
            { x: 5, y: 0 },
            { x: -1, y: 4 },
        ])
    })

    it('finds the middle of an arc along its sweep, either way round', () => {
        const half = Math.SQRT1_2 * 10
        const counterclockwise = createArc({
            center: { x: 0, y: 0 },
            radius: 10,
            startAngle: 0,
            sweep: Math.PI / 2,
        })
        const clockwise = createArc({
            center: { x: 0, y: 0 },
            radius: 10,
            startAngle: 0,
            sweep: -Math.PI / 2,
        })
        const [up] = midpointSnap.points([counterclockwise])
        const [down] = midpointSnap.points([clockwise])

        expect(up!.x).toBeCloseTo(half, 12)
        expect(up!.y).toBeCloseTo(half, 12)
        expect(down!.x).toBeCloseTo(half, 12)
        expect(down!.y).toBeCloseTo(-half, 12)
    })

    it('finds the middle of every polyline segment, the closing one included', () => {
        const triangle = createPolyline(
            {
                segments: [
                    createLine({ x: 0, y: 0 }, { x: 4, y: 0 }),
                    createLine({ x: 4, y: 0 }, { x: 4, y: 2 }),
                    createLine({ x: 4, y: 2 }, { x: 0, y: 0 }),
                ],
                closed: true,
            },
            { distance: 1e-7 },
        )

        expect(midpointSnap.points([triangle])).toEqual([
            { x: 2, y: 0 },
            { x: 4, y: 1 },
            { x: 2, y: 1 },
        ])
    })

    it('finds no midpoint on a circle', () => {
        expect(midpointSnap.points([createCircle({ x: 40, y: 0 }, 2)])).toEqual(
            [],
        )
    })
})
