import { type DxfToken } from '../raw/tokenize'

// Qualified scalar defaults in the independent R2000 corpus. Identity and references are checked separately.
// Each rule gives the ordered value(s) for one or more group codes in a subclass.
type Value = DxfToken['value']
type Defaults = readonly (readonly [Value | readonly Value[], ...number[]])[]

export const PLOT_SETTINGS: Defaults = [
    ['', 1, 6, 7],
    ['A3', 4],
    [7.5, 40, 42],
    [20, 41, 43],
    [420, 44],
    [297, 45],
    [0, 46, 47, 48, 49, 73, 76, 140, 141, 148, 149],
    [1, 72, 142, 143, 147],
    [5, 74],
    [16, 75],
    [2, 77],
    [300, 78],
]

export const LAYOUT: Defaults = [
    [0, 10, 12, 13, 17, 20, 22, 23, 26, 32, 33, 36, 37, 146],
    [420, 11],
    [1e20, 14, 24, 34],
    [-1e20, 15, 25, 35],
    [1, 16, 27, 70, 76],
    [297, 21],
]

export const MATERIAL: Defaults = [
    ['', 2, 4, 6, 7, 8, 9],
    [['', ''], 3],
    [
        1, 40, 41, 45, 46, 48, 71, 77, 78, 79, 140, 141, 143, 145, 146, 170,
        171, 172, 173, 174, 175, 176, 177, 178, 179, 270, 271, 272, 273, 274,
        275, 276,
    ],
    [[1, 1], 42, 72, 74, 75],
    [0.5, 44],
    [0, 70],
    [[1, 0, 1], 73],
    [-1023410177, 91],
    [63, 94],
]

export const MLINE_STYLE: Defaults = [
    ['', 3],
    [['BYLAYER', 'BYLAYER'], 6],
    [[0.5, -0.5], 49],
    [90, 51, 52],
    [[256, 256, 256], 62],
    [0, 70],
    [2, 71],
]

export const MLEADER_STYLE: Defaults = [
    [0, 40, 41, 141, 172, 176, 177, 271, 292, 295, 296, 297],
    [2, 42, 90, 170, 179],
    [8, 43],
    [4, 44, 45, 46],
    [1, 47, 49, 140, 142, 171, 173, 174, 175, 178, 290, 291, 294],
    [-1056964608, 91, 93, 94],
    [-2, 92],
    [3.75, 143],
    [9, 272, 273],
    ['', 300],
]

function fieldValues(tokens: readonly DxfToken[]) {
    const fields = new Map<number, Value[]>()

    for (const { code, value } of tokens) {
        const values = fields.get(code)

        if (values === undefined) {
            fields.set(code, [value])
        } else {
            values.push(value)
        }
    }

    return fields
}

export function matchDefaults(
    tokens: readonly DxfToken[],
    defaults: Defaults,
): boolean {
    const fields = fieldValues(tokens)

    for (const [expected, ...codes] of defaults) {
        const values = Array.isArray(expected) ? expected : [expected]

        for (const code of codes) {
            const actual = fields.get(code)

            if (actual !== undefined && !sameValues(actual, values)) {
                return false
            }

            fields.delete(code)
        }
    }

    return fields.size === 0
}

function sameValues(
    actual: readonly Value[],
    expected: readonly Value[],
): boolean {
    return (
        actual.length === expected.length &&
        actual.every((value, index) => value === expected[index])
    )
}
