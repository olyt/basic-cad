import { describe, expect, it } from 'vitest'
import { writeGroups, type DxfGroup } from './group-writer'
import { tokenizeDxf } from './tokenize'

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

    it.each<DxfGroup>([
        [1, 'two\nlines'],
        [1, 'carriage\rreturn'],
        [10, '1.0'],
        [10, Number.NaN],
        [70, 1.5],
        [70, '1'],
        [8, 0],
    ])('rejects group %s holding %j', (code, value) => {
        expect(() => writeGroups([[code, value]])).toThrow(RangeError)
    })
})
