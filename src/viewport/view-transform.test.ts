import { describe, expect, it } from 'vitest'
import { type Vector2 } from '../geometry/vector'
import { seededRandom } from '../test-support/random'
import {
    panBy,
    screenToWorld,
    worldToScreen,
    zoomAt,
    type View,
} from './view-transform'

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
