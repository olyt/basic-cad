import { type AciColor } from '../document/model/properties'

// Color 7 is white or black, whichever contrasts; the viewport is dark.
const CONTRAST_INK = '#f2f6fa'
const BASIC_COLORS = [
    '#ff0000',
    '#ffff00',
    '#00ff00',
    '#00ffff',
    '#0000ff',
    '#ff00ff',
    CONTRAST_INK,
    '#808080',
    '#c0c0c0',
]
const HUE_COUNT = 24
// Brightness of each hue's five shades, in twentieths.
const SHADES = [20, 13, 10, 6, 3]
// Red, green and blue start this many sixths around the hue circle.
const CHANNEL_OFFSETS = [5, 3, 1]
const GRAY_COUNT = 6

/** The CSS hex color of red, green and blue from 0 to 255. */
function hex(rgb: readonly number[]): string {
    return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

/** Red, green and blue of a hue at full brightness, in eighths; hues are 15° apart. */
function hueEighths(hue: number): number[] {
    return CHANNEL_OFFSETS.map((offset) => {
        const position = (offset * 4 + hue) % HUE_COUNT
        const dark = Math.max(0, Math.min(position, 16 - position, 4))

        return 2 * (4 - dark)
    })
}

/** A shade of a color, rounded down as in AutoCAD's table. */
function shade(eighths: readonly number[], twentieths: number): string {
    return hex(
        eighths.map((eighth) => Math.floor((255 * twentieths * eighth) / 160)),
    )
}

/** A hue's ten colors: each shade from the brightest, full and then pale (halfway to white). */
function hueColors(hue: number): string[] {
    const full = hueEighths(hue)
    const pale = full.map((eighths) => 4 + eighths / 2)

    return SHADES.flatMap((twentieths) => [
        shade(full, twentieths),
        shade(pale, twentieths),
    ])
}

/** Grays 250–255, from dark to white. */
function grays(): string[] {
    return Array.from({ length: GRAY_COUNT }, (_, step) => {
        const value = 51 + Math.floor((204 * step) / 5)

        return hex([value, value, value])
    })
}

// Index 0 is BYBLOCK in DXF, never a drawn color.
const PALETTE = [
    '',
    ...BASIC_COLORS,
    ...Array.from({ length: HUE_COUNT }, (_, hue) => hueColors(hue)).flat(),
    ...grays(),
]

/** The CSS color an ACI color is drawn in. */
export function aciCss(color: AciColor): string {
    return PALETTE[color]!
}
