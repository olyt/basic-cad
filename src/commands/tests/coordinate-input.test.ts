import { describe, expect, it } from 'vitest'
import { type Vector2 } from '../../geometry/math/vector'
import { parseCoordinate } from '../coordinate-input'

const FORMAT_MESSAGE =
    'Enter a point as x,y, @dx,dy or @distance<angle, or just a distance.'

/** The point parsed from absolute text, failing the test for anything else. */
function pointOf(text: string): Vector2 {
    const input = parseCoordinate(text)

    if (input.kind !== 'absolute') {
        throw new Error(`"${text}" is not an absolute coordinate.`)
    }

    return input.point
}

/** The offset parsed from relative text, failing the test for anything else. */
function offsetOf(text: string): Vector2 {
    const input = parseCoordinate(text)

    if (input.kind !== 'relative') {
        throw new Error(`"${text}" is not a relative coordinate.`)
    }

    return input.offset
}

/** Checks both components exactly, telling 0 from −0. */
function expectExactly(actual: Vector2, expected: Vector2): void {
    expect(Object.is(actual.x, expected.x)).toBe(true)
    expect(Object.is(actual.y, expected.y)).toBe(true)
}

describe('coordinate input', () => {
    it.each([
        ['10,20', { x: 10, y: 20 }],
        ['-1.5,+2', { x: -1.5, y: 2 }],
        ['.5,3.', { x: 0.5, y: 3 }],
        ['1e3,-2E-2', { x: 1000, y: -0.02 }],
        ['0.1,0.2', { x: 0.1, y: 0.2 }],
    ])('reads %s as an absolute point', (text, point) => {
        expect(parseCoordinate(text)).toEqual({ kind: 'absolute', point })
    })

    it.each([
        ['@100,0', { x: 100, y: 0 }],
        ['@-3,4.25', { x: -3, y: 4.25 }],
        ['@0,0', { x: 0, y: 0 }],
    ])('reads %s as an offset from the last point', (text, offset) => {
        expect(parseCoordinate(text)).toEqual({ kind: 'relative', offset })
    })

    it.each([
        ['10', 10],
        ['+2.5', 2.5],
        ['-.5', -0.5],
        ['1e3', 1000],
        ['-0', 0],
    ])('reads %s as a distance', (text, distance) => {
        expect(parseCoordinate(text)).toEqual({ kind: 'distance', distance })
    })

    it('reads typed −0 as 0', () => {
        expectExactly(pointOf('-0,-0'), { x: 0, y: 0 })
        expectExactly(offsetOf('@-0,-0.0'), { x: 0, y: 0 })
        expectExactly(offsetOf('@-0<0'), { x: 0, y: 0 })
    })

    it.each([
        ['@100<0', { x: 100, y: 0 }],
        ['@100<90', { x: 0, y: 100 }],
        ['@100<180', { x: -100, y: 0 }],
        ['@100<270', { x: 0, y: -100 }],
        ['@100<-90', { x: 0, y: -100 }],
        ['@100<450', { x: 0, y: 100 }],
        ['@100<-720', { x: 100, y: 0 }],
        ['@-10<0', { x: -10, y: 0 }],
        ['@-10<90', { x: 0, y: -10 }],
        ['@0<45', { x: 0, y: 0 }],
    ])('reads %s as an exact offset at a quarter turn', (text, offset) => {
        expectExactly(offsetOf(text), offset)
    })

    it('measures every quarter turn exactly, in both directions', () => {
        const axes = [
            { x: 7, y: 0 },
            { x: 0, y: 7 },
            { x: -7, y: 0 },
            { x: 0, y: -7 },
        ]

        for (let quarter = -12; quarter <= 12; quarter += 1) {
            const axis = axes[((quarter % 4) + 4) % 4]!

            expectExactly(offsetOf(`@7<${quarter * 90}`), axis)
        }
    })

    it.each([1e-14, -1e-14])(
        'preserves a polar angle of %s degrees',
        (angle) => {
            const { x, y } = offsetOf(`@1e10<${angle}`)

            expect(x).toBe(1e10)
            expect(y).toBeCloseTo((1e10 * angle * Math.PI) / 180, 18)
        },
    )

    it('keeps small signed offsets on both sides of the axes across full turns', () => {
        // One representable step at 360 degrees, also exact at 90 and 180.
        const step = 2 ** -44

        for (const delta of [step, -step]) {
            const shift = (1e10 * delta * Math.PI) / 180

            expect(offsetOf(`@1e10<${90 + delta}`).x).toBeCloseTo(-shift, 18)
            expect(offsetOf(`@1e10<${180 + delta}`).y).toBeCloseTo(-shift, 18)
            expect(offsetOf(`@1e10<${-90 + delta}`).x).toBeCloseTo(shift, 18)
            expect(offsetOf(`@1e10<${360 + delta}`).y).toBeCloseTo(shift, 18)
            expect(offsetOf(`@1e10<${-360 + delta}`).y).toBeCloseTo(shift, 18)
        }
    })

    it.each([
        ['@2<30', { x: Math.sqrt(3), y: 1 }],
        ['@2<45', { x: Math.SQRT2, y: Math.SQRT2 }],
        ['@2<135', { x: -Math.SQRT2, y: Math.SQRT2 }],
        ['@2<-60', { x: 1, y: -Math.sqrt(3) }],
        ['@2<390', { x: Math.sqrt(3), y: 1 }],
        [
            '@2<.5',
            { x: 2 * Math.cos(Math.PI / 360), y: 2 * Math.sin(Math.PI / 360) },
        ],
    ])('reads %s as degrees counterclockwise from +X', (text, { x, y }) => {
        const offset = offsetOf(text)

        expect(offset.x).toBeCloseTo(x, 14)
        expect(offset.y).toBeCloseTo(y, 14)
    })

    it('keeps the distance and direction of polar input', () => {
        for (let degrees = -1000; degrees <= 1000; degrees += 37.25) {
            const { x, y } = offsetOf(`@12.5<${degrees}`)
            const turn = (((degrees % 360) + 360) % 360) * (Math.PI / 180)

            expect(Math.hypot(x, y)).toBeCloseTo(12.5, 12)
            expect(Math.atan2(y, x)).toBeCloseTo(
                turn > Math.PI ? turn - 2 * Math.PI : turn,
                12,
            )
        }
    })

    it.each([
        '',
        '+',
        '1e',
        '10 20',
        '10,',
        ',10',
        '10,20,30',
        '1, 2',
        ' 1,2',
        '1,2 ',
        '1;2',
        '1.5.2,3',
        '1..2,3',
        '1e,2',
        '--1,2',
        '1,,2',
        '0x10,1',
        'Infinity,1',
        'NaN,1',
        'abc',
        '@',
        '@10',
        '@10<',
        '@<30',
        '@ 1,2',
        '@@1,2',
        '@10<30<40',
        '@10<30,5',
        '10<30',
        '1,2@',
    ])('rejects %j with a message', (text) => {
        expect(parseCoordinate(text)).toEqual({
            kind: 'invalid',
            message: FORMAT_MESSAGE,
        })
    })

    it.each([
        '1e400',
        '-1e400',
        '1e400,0',
        '0,-1e999',
        '@1,1e999',
        '@1e309<0',
        '@1<1e999',
    ])('rejects %s as a number beyond the range', (text) => {
        expect(parseCoordinate(text)).toEqual({
            kind: 'invalid',
            message: 'The number is too large.',
        })
    })

    it('reads a very large finite angle as a unit turn', () => {
        const { x, y } = offsetOf('@1<1e20')

        expect(Math.hypot(x, y)).toBeCloseTo(1, 14)
    })
})
