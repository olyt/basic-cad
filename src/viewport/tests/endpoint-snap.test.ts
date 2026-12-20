import { describe, expect, it } from 'vitest'
import {
    createArc,
    createCircle,
    createLine,
} from '../../geometry/curves/curve'
import { createPolyline } from '../../geometry/curves/polyline'
import { endpointSnap } from '../endpoint-snap'

describe('endpoint snap type', () => {
    it('finds the stored ends of lines, in the curves’ order', () => {
        const first = createLine({ x: 0, y: 0 }, { x: 10, y: 0 })
        const second = createLine({ x: 0.1, y: 0.7 }, { x: 1, y: 1 })
        const points = endpointSnap.points([first, second])

        expect(points).toEqual([
            first.start,
            first.end,
            second.start,
            second.end,
        ])
        expect(points[2]).toBe(second.start)
    })

    it('finds where an arc starts and ends, and every polyline vertex', () => {
        const arc = createArc({
            center: { x: 60, y: 0 },
            radius: 5,
            startAngle: 0,
            sweep: Math.PI,
        })
        const path = createPolyline(
            {
                segments: [
                    createLine({ x: 80, y: 0 }, { x: 90, y: 0 }),
                    createLine({ x: 90, y: 0 }, { x: 90, y: 10 }),
                ],
                closed: false,
            },
            { distance: 1e-7 },
        )
        const [start, end] = endpointSnap.points([arc])

        expect(start).toEqual({ x: 65, y: 0 })
        expect(end!.x).toBeCloseTo(55, 12)
        expect(end!.y).toBeCloseTo(0, 12)
        expect(endpointSnap.points([path])).toEqual([
            { x: 80, y: 0 },
            { x: 90, y: 0 },
            { x: 90, y: 0 },
            { x: 90, y: 10 },
        ])
    })

    it('finds no endpoints on a circle', () => {
        expect(endpointSnap.points([createCircle({ x: 40, y: 0 }, 2)])).toEqual(
            [],
        )
    })
})
