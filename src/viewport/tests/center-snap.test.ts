import { describe, expect, it } from 'vitest'
import {
    createArc,
    createCircle,
    createLine,
} from '../../geometry/curves/curve'
import { createPolyline } from '../../geometry/curves/polyline'
import { centerSnap } from '../center-snap'

describe('center snap type', () => {
    it('is triggered by touching the curve, not the center', () => {
        expect(centerSnap.trigger).toBe('curve')
    })

    it('finds the stored centers of circles and arcs, in the curves’ order', () => {
        const ring = createCircle({ x: 40, y: 0 }, 2)
        const bend = createArc({
            center: { x: 0.1, y: 0.7 },
            radius: 5,
            startAngle: 0,
            sweep: Math.PI / 2,
        })
        const [first, second] = centerSnap.points([ring, bend])

        expect(first).toBe(ring.center)
        expect(second).toBe(bend.center)
    })

    it('finds the centers of a polyline’s arc segments only, and none on a line', () => {
        const hook = createPolyline(
            {
                segments: [
                    createLine({ x: 100, y: 0 }, { x: 110, y: 0 }),
                    createArc({
                        center: { x: 110, y: 5 },
                        radius: 5,
                        startAngle: -Math.PI / 2,
                        sweep: Math.PI,
                    }),
                ],
                closed: false,
            },
            { distance: 1e-7 },
        )

        expect(centerSnap.points([hook])).toEqual([{ x: 110, y: 5 }])
        expect(
            centerSnap.points([createLine({ x: 0, y: 0 }, { x: 1, y: 1 })]),
        ).toEqual([])
    })
})
