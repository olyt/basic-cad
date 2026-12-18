import { FULL_TURN } from '../../geometry/math/angle'
import {
    bulgeToSegment,
    segmentToBulge,
    type BulgeSegment,
} from '../../geometry/curves/bulge'
import {
    type Arc,
    type Polyline,
    type PolylineSegment,
} from '../../geometry/curves/curve'
import { segmentEndpoints } from '../../geometry/curves/segment'
import {
    pointsCoincide,
    type ModelTolerance,
} from '../../geometry/math/tolerance'
import { type Vector2 } from '../../geometry/math/vector'

const BULGE_MESSAGE = 'Segment has no exact LWPOLYLINE bulge.'
const VERTEX_MESSAGE =
    'LWPOLYLINE vertices cannot preserve this segment within model tolerance.'

type Endpoints = ReturnType<typeof segmentEndpoints>
type CheckedSegment = { bulge: BulgeSegment; ends: Endpoints } | string

/** The segment's exact bulge, or undefined when no bulge reproduces it. */
function bulgeOf(segment: PolylineSegment): BulgeSegment | undefined {
    try {
        return segmentToBulge(segment)
    } catch (error) {
        if (!(error instanceof RangeError)) {
            throw error
        }

        return undefined
    }
}

/** Upper bound on the distance between two arcs over the whole sweep; an angle shift d moves a point by at most r × |d|. */
function arcDeviation(source: Arc, rebuilt: Arc): number {
    const center = Math.hypot(
        source.center.x - rebuilt.center.x,
        source.center.y - rebuilt.center.y,
    )
    const high = Math.max(source.startAngle, rebuilt.startAngle)
    const low = Math.min(source.startAngle, rebuilt.startAngle)
    const start = Math.min(high - low, FULL_TURN - high + low)
    const sweep = Math.abs(source.sweep - rebuilt.sweep)
    const radius = Math.abs(source.radius - rebuilt.radius)

    return (
        center +
        radius +
        Math.min(source.radius, rebuilt.radius) * (start + sweep)
    )
}

interface SegmentToWrite {
    readonly source: PolylineSegment
    readonly bulge: BulgeSegment
    readonly endVertex: Vector2
}

/** Rebuilds the segment from the DXF vertices it will share; returns its bulge and ends, or why it fails. */
function checkSegment(
    { source, bulge, endVertex }: SegmentToWrite,
    tolerance: ModelTolerance,
): CheckedSegment {
    const encoded = { ...bulge, end: endVertex }

    try {
        const rebuilt = bulgeToSegment(encoded)
        const ends = segmentEndpoints(rebuilt)

        if (!pointsCoincide(bulge.start, ends.start, tolerance)) {
            return VERTEX_MESSAGE
        }

        // The rebuilt end must meet both the written vertex and the original end.
        const endMatches = [bulge.end, endVertex].every((point) =>
            pointsCoincide(point, ends.end, tolerance),
        )

        if (!endMatches) {
            return VERTEX_MESSAGE
        }

        if (source.type !== rebuilt.type) {
            return VERTEX_MESSAGE
        }

        const deviation =
            source.type === 'arc' && rebuilt.type === 'arc'
                ? arcDeviation(source, rebuilt)
                : 0

        if (deviation > tolerance.distance) {
            return VERTEX_MESSAGE
        }

        return { bulge: encoded, ends }
    } catch (error) {
        if (!(error instanceof RangeError)) {
            throw error
        }

        return VERTEX_MESSAGE
    }
}

/** Checks each segment against the vertex it will share with the next one. */
function rebuildSegments(polyline: Polyline, tolerance: ModelTolerance) {
    const { segments } = polyline

    return segments.map((source, index) => {
        const bulge = bulgeOf(source)

        if (bulge === undefined) {
            return BULGE_MESSAGE
        }

        const next =
            segments[index + 1] ?? (polyline.closed ? segments[0] : undefined)
        const endVertex =
            next === undefined ? bulge.end : segmentEndpoints(next).start

        return checkSegment({ source, bulge, endVertex }, tolerance)
    })
}

/** The bulges to write, and every segment that shared DXF vertices cannot preserve. */
export function checkPolylineVertices(
    polyline: Polyline,
    tolerance: ModelTolerance,
) {
    const checked = rebuildSegments(polyline, tolerance)
    const failures: { segment: number; message: string }[] = []
    const written: BulgeSegment[] = []

    for (const [segment, current] of checked.entries()) {
        if (typeof current === 'string') {
            failures.push({ segment, message: current })
            continue
        }

        written.push(current.bulge)

        // At a joint both ends must meet each other as well as the shared vertex.
        const previous =
            segment > 0 || polyline.closed ? checked.at(segment - 1) : undefined
        const meetsPrevious =
            typeof previous !== 'object' ||
            pointsCoincide(previous.ends.end, current.ends.start, tolerance)

        if (!meetsPrevious) {
            failures.push({ segment, message: VERTEX_MESSAGE })
        }
    }

    return { written, failures }
}
