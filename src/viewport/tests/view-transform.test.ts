import { describe, expect, it } from 'vitest'
import { type Vector2 } from '../../geometry/math/vector'
import { seededRandom } from '../../test-support/random'
import {
    fitBounds,
    panBy,
    screenToWorld,
    viewBounds,
    worldToScreen,
    zoomAt,
    type View,
} from '../view-transform'

const view: View = {
    center: { x: 30, y: -12 },
    scale: 4,
    width: 800,
    height: 600,
}

/** Fails unless both coordinates are within the allowed distance. */
// eslint-disable-next-line max-params -- two compared points and the distance allowed between them read best in call order
function expectNear(actual: Vector2, expected: Vector2, allowed: number) {
    expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(allowed)
    expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(allowed)
}

describe('view transform', () => {
    it('puts the camera center in the middle of the viewport, with world Y pointing up', () => {
        expect(worldToScreen(view, view.center)).toEqual({ x: 400, y: 300 })
        expect(worldToScreen(view, { x: 31, y: -11 })).toEqual({
            x: 404,
            y: 296,
        })
        expect(screenToWorld(view, { x: 0, y: 0 })).toEqual({ x: -70, y: 63 })
    })

    it('converts world to screen and back, and screen to world and back', () => {
        const random = seededRandom(71)
        const coordinate = () => random.sign() * random.magnitude(-3, 6)

        for (let index = 0; index < 2_000; index++) {
            const sample: View = {
                center: { x: coordinate(), y: coordinate() },
                scale: random.magnitude(-6, 6),
                width: 1280,
                height: 720,
            }
            const world = { x: coordinate(), y: coordinate() }
            const screen = {
                x: random.between(0, 1280),
                y: random.between(0, 720),
            }
            const centerReach =
                Math.abs(sample.center.x) + Math.abs(sample.center.y)
            const worldReach = Math.abs(world.x) + Math.abs(world.y)

            expectNear(
                screenToWorld(sample, worldToScreen(sample, world)),
                world,
                (worldReach + centerReach + 2_000 / sample.scale) * 1e-14,
            )
            expectNear(
                worldToScreen(sample, screenToWorld(sample, screen)),
                screen,
                (centerReach * sample.scale + 2_000) * 1e-14,
            )
        }
    })

    it('keeps the world point under the cursor fixed while zooming', () => {
        const anchors = [
            { x: 0, y: 0 },
            { x: 800, y: 600 },
            { x: 123.4, y: 456.7 },
        ]

        for (const anchor of anchors) {
            for (const factor of [1.2, 1 / 1.2, 10, 0.01]) {
                const zoomed = { ...view, ...zoomAt(view, { anchor, factor }) }

                expect(zoomed.scale).toBe(view.scale * factor)
                expectNear(
                    screenToWorld(zoomed, anchor),
                    screenToWorld(view, anchor),
                    1e-12,
                )
            }
        }
    })

    it('stops at the zoom limits and still keeps the cursor point fixed', () => {
        const anchor = { x: 700, y: 50 }
        const limits = [
            { scale: 2e-12, factor: 0.1, limit: 1e-12 },
            { scale: 5e8, factor: 10, limit: 1e9 },
        ]

        for (const { scale, factor, limit } of limits) {
            const near = { ...view, scale }
            const zoomed = { ...view, ...zoomAt(near, { anchor, factor }) }
            const fixed = screenToWorld(near, anchor)

            expect(zoomed.scale).toBe(limit)
            expectNear(
                worldToScreen(zoomed, fixed),
                anchor,
                Math.abs(fixed.x * limit) * 1e-15 + 1e-9,
            )
        }
    })

    it('moves the drawing with a dragged pointer', () => {
        const grabbed = screenToWorld(view, { x: 250, y: 120 })
        const moved = { ...view, ...panBy(view, { x: 40, y: -25 }) }

        expect(moved.scale).toBe(view.scale)
        expect(worldToScreen(moved, grabbed)).toEqual({ x: 290, y: 95 })
    })
})

describe('fitting a box in the view', () => {
    const size = { width: 800, height: 600 }
    const margin = 24

    /** The camera fitting the box from (x1, y1) to (x2, y2) in the 800 × 600 view. */
    function fit([x1, y1]: number[], [x2, y2]: number[]) {
        const bounds = { min: { x: x1!, y: y1! }, max: { x: x2!, y: y2! } }

        return fitBounds(size, { bounds, margin })
    }

    it('centers the box and leaves the margin on its tighter side', () => {
        const wide = fit([0, 0], [100, 50])
        const tall = fit([0, 0], [10, 100])

        expect(wide).toEqual({ center: { x: 50, y: 25 }, scale: 7.52 })
        expect(worldToScreen({ ...size, ...wide }, { x: 0, y: 0 })).toEqual({
            x: 24,
            y: 488,
        })
        expect(tall).toEqual({ center: { x: 5, y: 50 }, scale: 5.52 })
        expect(worldToScreen({ ...size, ...tall }, { x: 10, y: 100 })).toEqual({
            x: 427.6,
            y: 24,
        })
    })

    it('fits a box that is flat on one axis by its other axis', () => {
        expect(fit([-50, 3], [50, 3])).toEqual({
            center: { x: 0, y: 3 },
            scale: 7.52,
        })
        expect(fit([7, -100], [7, 100])).toEqual({
            center: { x: 7, y: 0 },
            scale: 2.76,
        })
    })

    it('stays within the zoom limits and keeps huge centers finite', () => {
        expect(fit([-1e15, 0], [1e15, 1]).scale).toBe(1e-12)
        expect(fit([0, 0], [1e-9, 1e-9]).scale).toBe(1e9)
        expect(fit([1e308, 0], [1.6e308, 1]).center).toEqual({
            x: 1.3e308,
            y: 0.5,
        })
    })

    it('fits a viewport smaller than its margins into a single pixel', () => {
        const bounds = { min: { x: 0, y: 0 }, max: { x: 2, y: 1 } }

        expect(
            fitBounds({ width: 20, height: 30 }, { bounds, margin }).scale,
        ).toBe(0.5)
    })
})

describe('the box a view shows', () => {
    it('spans the screen, y up, grown by the margin in pixels', () => {
        const view = {
            center: { x: 10, y: -5 },
            scale: 4,
            width: 200,
            height: 100,
        }

        expect(viewBounds(view, 0)).toEqual({
            min: { x: -15, y: -17.5 },
            max: { x: 35, y: 7.5 },
        })
        expect(viewBounds(view, 8)).toEqual({
            min: { x: -17, y: -19.5 },
            max: { x: 37, y: 9.5 },
        })
    })
})
