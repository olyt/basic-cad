import { formatDxfReal } from './real-format'
import { valueType } from './tokenize'

export type DxfGroup = readonly [code: number, value: string | number]

/** Writes a group value the way the tokenizer reads that code: plain decimal, whole number or verbatim text. */
function formatValue([code, value]: DxfGroup): string {
    const type = valueType(code)

    if (type === 'double' && typeof value === 'number') {
        return formatDxfReal(value)
    }

    if (type === 'integer' && Number.isSafeInteger(value)) {
        return String(value)
    }

    // A line break inside a string would shift every following code/value pair.
    const singleLine = typeof value === 'string' && !/[\r\n]/.test(value)

    if (type === 'string' && singleLine) {
        return String(value)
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
