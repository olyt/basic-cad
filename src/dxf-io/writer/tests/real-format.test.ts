import { describe, expect, it } from 'vitest'
import { MAX_COORDINATE } from '../../../geometry/curves/curve'
import { seededRandom, type TestRandom } from '../../../test-support/random'
import { formatDxfReal } from '../real-format'
import { tokenizeDxf } from '../../raw/tokenize'

const PLAIN_DECIMAL = /^-?\d+\.\d+$/

/** Reads a written real back through the DXF tokenizer as an X coordinate. */
function readBack(text: string): number | string | undefined {
    const result = tokenizeDxf(`10\n${text}\n0\nEOF\n`)

    return result.kind === 'tokens' ? result.tokens[0]?.value : undefined
}

/** Builds a finite double from random sign, exponent and mantissa bits. */
function randomDouble(random: TestRandom): number {
    const view = new DataView(new ArrayBuffer(8))

    do {
        view.setUint32(0, Math.floor(random.between(0, 2 ** 32)))
        view.setUint32(4, Math.floor(random.between(0, 2 ** 32)))
    } while (!Number.isFinite(view.getFloat64(0)))

    return view.getFloat64(0)
}

describe('DXF real formatting', () => {
    it.each([
        [1e-9, '0.000000001'],
        [1e12, '1000000000000.0'],
        [-0, '-0.0'],
        [0, '0.0'],
        [1, '1.0'],
        [-2.5, '-2.5'],
        [0.1, '0.1'],
        [123.456, '123.456'],
        [1.5e-7, '0.00000015'],
        [-1e-7, '-0.0000001'],
        [MAX_COORDINATE, '1000000000000000.0'],
        [1e21, '1000000000000000000000.0'],
        [Number('0.12345678901234567'), '0.12345678901234566'],
        [2 ** 53 + 2, '9007199254740994.0'],
    ])('writes %s as %s', (value, text) => {
        expect(formatDxfReal(value)).toBe(text)
        expect(Object.is(readBack(text), value)).toBe(true)
    })

    it('writes the smallest and largest doubles without exponents', () => {
        const smallest = formatDxfReal(Number.MIN_VALUE)
        const largest = formatDxfReal(-Number.MAX_VALUE)

        expect(smallest).toBe(`0.${'0'.repeat(323)}5`)
        expect(largest).toBe(`-17976931348623157${'0'.repeat(292)}.0`)
        expect(readBack(smallest)).toBe(Number.MIN_VALUE)
        expect(readBack(largest)).toBe(-Number.MAX_VALUE)
    })

    it('reads every random finite double back exactly from plain decimal text', () => {
        const random = seededRandom(52)

        for (let sample = 0; sample < 20_000; sample += 1) {
            const value =
                sample % 2 === 0
                    ? randomDouble(random)
                    : random.sign() * random.magnitude(-12, 16)
            const text = formatDxfReal(value)

            expect(text).toMatch(PLAIN_DECIMAL)
            expect(Object.is(readBack(text), value), text).toBe(true)
        }
    })

    it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
        'rejects %s',
        (value) => {
            expect(() => formatDxfReal(value)).toThrow(RangeError)
        },
    )
})
