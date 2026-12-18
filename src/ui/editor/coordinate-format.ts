import { type Vector2 } from '@/geometry/math/vector'

export const DISPLAY_PRECISION = 4

/** Fixed decimals; a value that rounds to zero is shown without a minus sign. */
function formatNumber(value: number, precision: number): string {
    const text = value.toFixed(precision)

    return Number(text) === 0 ? (0).toFixed(precision) : text
}

/** A point as `x, y` text rounded to the precision; the point itself is never rounded. */
export function formatPoint(point: Vector2, precision: number): string {
    return `${formatNumber(point.x, precision)}, ${formatNumber(point.y, precision)}`
}
