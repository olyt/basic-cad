import { describe, expect, it } from 'vitest'
import { type Vector2 } from '../../geometry/math/vector'
import { orthoPoint } from '../ortho'

const base = { x: 10, y: 20 }

/** The pointer's own point, locked. */
function lock(pointer: Vector2): Vector2 {
    return orthoPoint(base, { pointer, target: pointer })
}

describe('ortho point', () => {
    it('keeps the longer of the two distances from the base, in every direction', () => {
        expect(lock({ x: 17, y: 23 })).toEqual({ x: 17, y: 20 })
        expect(lock({ x: 1, y: 23 })).toEqual({ x: 1, y: 20 })
        expect(lock({ x: 13, y: 29 })).toEqual({ x: 10, y: 29 })
        expect(lock({ x: 7, y: 2 })).toEqual({ x: 10, y: 2 })
    })

    it('takes the horizontal on a tie, and stays on the base there', () => {
        expect(lock({ x: 13, y: 17 })).toEqual({ x: 13, y: 20 })
        expect(lock(base)).toEqual(base)
    })

    it('locks another point in the direction of the pointer', () => {
        const pointer = { x: 15, y: 26 }

        expect(orthoPoint(base, { pointer, target: { x: 20, y: 30 } })).toEqual(
            { x: 10, y: 30 },
        )
    })
})
