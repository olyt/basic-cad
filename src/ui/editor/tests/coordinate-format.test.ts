import { describe, expect, it } from 'vitest'
import { formatPoint } from '../coordinate-format'

describe('coordinate format', () => {
    it('rounds only the text to the display precision, never the point', () => {
        const point = Object.freeze({ x: 1234.567891, y: -0.000004 })

        expect(formatPoint(point, 4)).toBe('1234.5679, 0.0000')
        expect(formatPoint(point, 2)).toBe('1234.57, 0.00')
        expect(formatPoint(point, 0)).toBe('1235, 0')
        expect(formatPoint(point, 8)).toBe('1234.56789100, -0.00000400')
        expect(point).toEqual({ x: 1234.567891, y: -0.000004 })
    })
})
