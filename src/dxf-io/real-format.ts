/** True for negative numbers and negative zero. */
function isNegative(value: number): boolean {
    return value < 0 || Object.is(value, -0)
}

/** Puts the decimal point after the first `point` digits, padding with zeros and keeping one fractional digit. */
function placePoint(digits: string, point: number): string {
    if (point <= 0) {
        return `0.${'0'.repeat(-point)}${digits}`
    }

    if (point >= digits.length) {
        return `${digits}${'0'.repeat(point - digits.length)}.0`
    }

    return `${digits.slice(0, point)}.${digits.slice(point)}`
}

/** Writes a DXF real in plain decimal notation that reads back as exactly the same double, including -0. */
export function formatDxfReal(value: number): string {
    if (!Number.isFinite(value)) {
        throw new RangeError('A DXF real must be finite.')
    }

    // Without an argument, toExponential gives the shortest digits that read back as the same double.
    const [mantissa, exponent] = Math.abs(value).toExponential().split('e')
    const digits = mantissa!.replace('.', '')
    const sign = isNegative(value) ? '-' : ''

    return sign + placePoint(digits, Number(exponent) + 1)
}
