import { describe, expect, it } from 'vitest'
import { writeGroups, type DxfGroup } from '../group-writer'
import { tokenizeDxf } from '../../raw/tokenize'
import { decodeUnicodeEscapes } from '../../raw/unicode-escape'

describe('DXF group writer', () => {
    it('writes each value by its group type with right-aligned codes', () => {
        expect(
            writeGroups([
                [0, 'SECTION'],
                [10, 1e-9],
                [20, -0],
                [70, 4],
                [370, -3],
                [1, ''],
                [999, 'note'],
            ]),
        ).toBe(
            '  0\nSECTION\n 10\n0.000000001\n 20\n-0.0\n 70\n4\n370\n-3\n  1\n\n999\nnote\n',
        )
    })

    it('reads back through the tokenizer as the same codes and values', () => {
        const groups: DxfGroup[] = [
            [0, 'LINE'],
            [5, '2A'],
            [10, 0.1],
            [21, 1e12],
            [90, 2 ** 31 - 1],
            [1001, 'APP'],
            [1040, -2.5],
            [0, 'EOF'],
        ]
        const result = tokenizeDxf(writeGroups(groups))

        expect(result.kind).toBe('tokens')
        expect(
            result.kind === 'tokens' &&
                result.tokens.map(({ code, value }) => [code, value]),
        ).toEqual(groups)
    })

    it.each([
        ['Café', 'Caf\\U+00E9'],
        ['План', '\\U+041F\\U+043B\\U+0430\\U+043D'],
        ['墙', '\\U+5899'],
        ['😀', '\\U+D83D\\U+DE00'],
        ['tab\there', 'tab\\U+0009here'],
        ['two\r\nlines', 'two\\U+000D\\U+000Alines'],
        ['plain ASCII ~', 'plain ASCII ~'],
    ])(
        'escapes %j to ASCII that decodes back to the same text',
        (text, escaped) => {
            const written = writeGroups([[2, text]])
            const result = tokenizeDxf(`${written}  0\nEOF\n`)

            expect(written).toBe(`  2\n${escaped}\n`)
            expect(written).toMatch(/^[\x20-\x7E\n]*$/)
            expect(
                result.kind === 'tokens' &&
                    decodeUnicodeEscapes(String(result.tokens[0]?.value)),
            ).toBe(text)
        },
    )

    it.each<DxfGroup>([
        [10, '1.0'],
        [10, Number.NaN],
        [70, 1.5],
        [70, '1'],
        [8, 0],
    ])('rejects group %s holding %j', (code, value) => {
        expect(() => writeGroups([[code, value]])).toThrow(RangeError)
    })
})
