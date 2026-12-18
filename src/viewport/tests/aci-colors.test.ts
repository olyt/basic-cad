import { describe, expect, it } from 'vitest'
import { createAciColor } from '../../document/model/properties'
import { aciCss } from '../aci-colors'

/** The CSS color of an ACI index. */
function css(index: number): string {
    return aciCss(createAciColor(index))
}

describe('ACI colors', () => {
    it('gives the nine basic colors, with 7 light against the dark viewport', () => {
        expect(Array.from({ length: 9 }, (_, index) => css(index + 1))).toEqual(
            [
                '#ff0000',
                '#ffff00',
                '#00ff00',
                '#00ffff',
                '#0000ff',
                '#ff00ff',
                '#f2f6fa',
                '#808080',
                '#c0c0c0',
            ],
        )
    })

    // Expected values are AutoCAD's, as listed by ezdxf.
    it.each([
        [10, '#ff0000'],
        [11, '#ff7f7f'],
        [12, '#a50000'],
        [13, '#a55252'],
        [14, '#7f0000'],
        [15, '#7f3f3f'],
        [16, '#4c0000'],
        [17, '#4c2626'],
        [18, '#260000'],
        [19, '#261313'],
        [20, '#ff3f00'],
        [21, '#ff9f7f'],
        [42, '#a57c00'],
        [43, '#a59152'],
        [49, '#262113'],
        [60, '#bfff00'],
        [90, '#00ff00'],
        [130, '#00ffff'],
        [145, '#3f6f7f'],
        [170, '#0000ff'],
        [210, '#ff00ff'],
        [240, '#ff003f'],
        [248, '#260009'],
    ])('gives hue color %i as %s', (index, expected) => {
        expect(css(index)).toBe(expected)
    })

    it('steps the grays 250–255 evenly up to white', () => {
        expect([250, 251, 252, 253, 254, 255].map(css)).toEqual([
            '#333333',
            '#5b5b5b',
            '#848484',
            '#adadad',
            '#d6d6d6',
            '#ffffff',
        ])
    })
})
