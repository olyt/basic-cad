import { describe, expect, it } from 'vitest'
import {
    createArc,
    createCircle,
    createLine,
    type Curve,
    type Line,
} from '../../geometry/curves/curve'
import { createPolyline } from '../../geometry/curves/polyline'
import { type Vector2 } from '../../geometry/math/vector'
import { intersectionSnap } from '../intersection-snap'

/** The line from (x1, y1) to (x2, y2). */
function line([x1, y1]: number[], [x2, y2]: number[]): Line {
    return createLine({ x: x1!, y: y1! }, { x: x2!, y: y2! })
}

/** The crossings the type finds on the curves with all of them in reach. */
function crossings(...curves: Curve[]): Vector2[] {
    return intersectionSnap.points(curves, {
        point: { x: 0, y: 0 },
        tolerance: 1000,
    })
}

describe('intersection snap type', () => {
    it('finds the exact point where two lines cross', () => {
        expect(crossings(line([1, 1], [4, 2]), line([1, 2], [4, 1]))).toEqual([
            { x: 2.5, y: 1.5 },
        ])
    })

    it('finds where lines, circles and arcs cross, an arc only along its sweep', () => {
        const circle = createCircle({ x: 10, y: 5 }, 5)
        const upperHalf = createArc({
            center: { x: 30, y: 5 },
            radius: 5,
            startAngle: 0,
            sweep: Math.PI,
        })

        expect(crossings(circle, line([10, 1], [10, 20]))).toEqual([
            { x: 10, y: 10 },
        ])
        expect(crossings(upperHalf, line([30, -20], [30, 20]))).toEqual([
            { x: 30, y: 10 },
        ])
        expect(crossings(circle, createCircle({ x: 16, y: 5 }, 5))).toEqual(
            expect.arrayContaining([
                { x: 13, y: 9 },
                { x: 13, y: 1 },
            ]),
        )
    })

    it('finds where a polyline crosses itself', () => {
        const bow = createPolyline(
            {
                segments: [
                    line([1, 1], [5, 5]),
                    line([5, 5], [5, 1]),
                    line([5, 1], [1, 5]),
                ],
                closed: false,
            },
            { distance: 1e-7 },
        )

        expect(crossings(bow)).toContainEqual({ x: 3, y: 3 })
    })

    it('finds nothing where curves overlap, run parallel or would only cross if extended', () => {
        const base = line([1, 1], [10, 1])

        expect(crossings(base, line([5, 1], [15, 1]))).toEqual([])
        expect(crossings(base, line([1, 2], [10, 2]))).toEqual([])
        expect(crossings(base, line([5, 2], [5, 9]))).toEqual([])
        expect(crossings(base)).toEqual([])
    })

    it('looks only at curves the pointer touches', () => {
        const base = line([0, 0], [10, 0])
        const post = line([9, -5], [9, 5])
        const near = (x: number) => ({ point: { x, y: 0.5 }, tolerance: 1 })

        expect(intersectionSnap.points([base, post], near(8))).toEqual([
            { x: 9, y: 0 },
        ])
        expect(intersectionSnap.points([base, post], near(7))).toEqual([])
    })

    it('in a crowded spot looks at the 25 nearest pieces', () => {
        const fan = Array.from({ length: 30 }, (_, index) =>
            line([-50, 20 + index], [50, 21 + 2 * index]),
        )
        const crossed = [line([1, 1], [4, 2]), line([1, 2], [4, 1])]

        expect(crossings(...fan, ...crossed)).toContainEqual({
            x: 2.5,
            y: 1.5,
        })

        const star = Array.from({ length: 30 }, (_, index) =>
            line([-50, -index], [50, index + 1]),
        )

        expect(crossings(...star)).toHaveLength((25 * 24) / 2)
    })
})
