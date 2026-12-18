import { type Arc, type Curve } from '../geometry/curves/curve'
import { circularEvaluation } from '../geometry/curves/segment'
import { type Vector2 } from '../geometry/math/vector'

/** An arc's start, middle and end. */
function arcPoints(arc: Arc): Vector2[] {
    return [0, 0.5, 1].map(
        (parameter) => circularEvaluation(arc, parameter).point,
    )
}

/** The same arc traversed counterclockwise, as a DXF ARC stores it. */
function counterclockwise(arc: Arc): Arc {
    return arc.sweep > 0
        ? arc
        : { ...arc, startAngle: arc.startAngle + arc.sweep, sweep: -arc.sweep }
}

/** Points that pin a curve down; standalone arcs are taken counterclockwise, polyline arcs keep their direction. */
function samples(curve: Curve): Vector2[] {
    switch (curve.type) {
        case 'line':
            return [curve.start, curve.end]
        case 'circle':
            return [
                curve.center,
                { x: curve.center.x + curve.radius, y: curve.center.y },
            ]
        case 'arc':
            return arcPoints(counterclockwise(curve))
        case 'polyline':
            return curve.segments.flatMap((segment) =>
                segment.type === 'line'
                    ? [segment.start, segment.end]
                    : arcPoints(segment),
            )
    }
}

/** True for a closed polyline. */
function closed(curve: Curve): boolean {
    return curve.type === 'polyline' && curve.closed
}

/** The largest distance between matching sample points; Infinity when the curves differ in kind or shape. */
export function curveDistance(a: Curve, b: Curve): number {
    const first = samples(a)
    const second = samples(b)
    const sameShape =
        a.type === b.type &&
        first.length === second.length &&
        closed(a) === closed(b)

    if (!sameShape) {
        return Number.POSITIVE_INFINITY
    }

    return Math.max(
        ...first.map((point, index) =>
            Math.hypot(point.x - second[index]!.x, point.y - second[index]!.y),
        ),
    )
}
