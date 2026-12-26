import { describe, expect, it } from 'vitest'
import { gridPoint } from '../grid-snap'

describe('grid snap', () => {
    it('moves a point to the nearest multiple of 10 on each axis', () => {
        expect(gridPoint({ x: 13, y: 26 })).toEqual({ x: 10, y: 30 })
        expect(gridPoint({ x: -13, y: -26 })).toEqual({ x: -10, y: -30 })
        expect(gridPoint({ x: 120, y: -70 })).toEqual({ x: 120, y: -70 })
    })

    it('gives a plain zero next to the origin, never -0', () => {
        expect(gridPoint({ x: -4, y: 4 })).toEqual({ x: 0, y: 0 })
    })
})
