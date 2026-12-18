import { formatDxfReal } from './real-format'
import { valueType } from '../raw/tokenize'

export type DxfGroup = readonly [code: number, value: string | number]

// Matches each UTF-16 unit outside printable ASCII, so a surrogate pair matches as two units.
const NON_ASCII = /[^\x20-\x7E]/g

/** Escapes text to ASCII with R2000 \U+XXXX escapes; line breaks are escaped too, so pairs never shift. */
function escapeText(text: string): string {
    return text.replace(
        NON_ASCII,
        (unit) =>
            `\\U+${unit.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
    )
}

/** Writes a group value the way the tokenizer reads that code: plain decimal, whole number or escaped text. */
function formatValue([code, value]: DxfGroup): string {
    const type = valueType(code)

    if (type === 'double' && typeof value === 'number') {
        return formatDxfReal(value)
    }

    if (type === 'integer' && Number.isSafeInteger(value)) {
        return String(value)
    }

    if (type === 'string' && typeof value === 'string') {
        return escapeText(value)
    }

    throw new RangeError(`Group ${code} cannot hold ${JSON.stringify(value)}.`)
}

/** Writes groups as DXF text: codes right-aligned to three characters, LF line endings. */
export function writeGroups(groups: readonly DxfGroup[]): string {
    return groups
        .map(
            (group) =>
                `${String(group[0]).padStart(3)}\n${formatValue(group)}\n`,
        )
        .join('')
}
