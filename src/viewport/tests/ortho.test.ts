import { describe, expect, it } from 'vitest'
import { orthoPoint } from '../ortho'

const base = { x: 10, y: 20 }

describe('ortho point', () => {
    it('keeps the longer of the two distances from the base, in every direction', () => {
        expect(orthoPoint(base, { x: 17, y: 23 })).toEqual({ x: 17, y: 20 })
        expect(orthoPoint(base, { x: 1, y: 23 })).toEqual({ x: 1, y: 20 })
        expect(orthoPoint(base, { x: 13, y: 29 })).toEqual({ x: 10, y: 29 })
        expect(orthoPoint(base, { x: 7, y: 2 })).toEqual({ x: 10, y: 2 })
    })

    it('takes the horizontal on a tie, and stays on the base there', () => {
        expect(orthoPoint(base, { x: 13, y: 17 })).toEqual({ x: 13, y: 20 })
        expect(orthoPoint(base, base)).toEqual(base)
    })
})
