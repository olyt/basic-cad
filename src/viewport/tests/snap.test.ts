import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { admitDocument } from '../../document/admission/document-admission'
import { createIdState, parseId } from '../../document/model/id'
import { type Entity, type Layer } from '../../document/model/schema'
import {
    createArc,
    createCircle,
    createLine,
    type Arc,
    type Circle,
    type Curve,
    type Line,
    type Polyline,
} from '../../geometry/curves/curve'
import { createPolyline } from '../../geometry/curves/polyline'
import { type Vector2 } from '../../geometry/math/vector'
import { centerSnap } from '../center-snap'
import { endpointSnap } from '../endpoint-snap'
import { intersectionSnap } from '../intersection-snap'
import { midpointSnap } from '../midpoint-snap'
import { findSnap, type SnapType } from '../snap'

const { document: empty } = createEmptyDocument(createIdState('snap', 0), {
    modelTolerance: { distance: 1e-7 },
})
const zero = empty.layers[0]!

/** A layer like layer 0 with the given name and properties. */
function layer(name: string, properties: Partial<Layer>): Layer {
    return {
        ...zero,
        id: parseId('layer', `layer:${name}:0`),
        name,
        ...properties,
    }
}

const hidden = layer('Hidden', { visible: false })
const frozen = layer('Frozen', { frozen: true })
const locked = layer('Locked', { locked: true })

/** An entity with the curve on the layer. */
function entity(
    name: string,
    { geometry, layer: { id } }: { geometry: Curve; layer: Layer },
): Entity {
    return {
        ...empty.defaults,
        id: parseId('entity', `entity:${name}:0`),
        layerId: id,
        geometry,
    }
}

/** The line from (x1, y1) to (x2, y2). */
function line([x1, y1]: number[], [x2, y2]: number[]): Line {
    return createLine({ x: x1!, y: y1! }, { x: x2!, y: y2! })
}

const document = admitDocument({
    ...empty,
    layers: [zero, hidden, frozen, locked],
    entities: [
        entity('base', { geometry: line([0, 0], [10, 0]), layer: zero }),
        entity('post', { geometry: line([10, 3], [10, 10]), layer: zero }),
        entity('hidden', { geometry: line([0, 1], [5, 1]), layer: hidden }),
        entity('frozen', { geometry: line([0, -1], [5, -1]), layer: frozen }),
        entity('locked', { geometry: line([20, 0], [30, 0]), layer: locked }),
        entity('ring', {
            geometry: createCircle({ x: 40, y: 0 }, 2),
            layer: zero,
        }),
        entity('bend', {
            geometry: createArc({
                center: { x: 60, y: 0 },
                radius: 5,
                startAngle: 0,
                sweep: Math.PI / 2,
            }),
            layer: zero,
        }),
        entity('path', {
            geometry: createPolyline(
                {
                    segments: [line([80, 0], [90, 0]), line([90, 0], [90, 10])],
                    closed: false,
                },
                { distance: 1e-7 },
            ),
            layer: zero,
        }),
        entity('halo', {
            geometry: createCircle({ x: 44.5, y: 0 }, 2),
            layer: zero,
        }),
        entity('hook', {
            geometry: createPolyline(
                {
                    segments: [
                        line([100, 0], [110, 0]),
                        createArc({
                            center: { x: 110, y: 5 },
                            radius: 5,
                            startAngle: -Math.PI / 2,
                            sweep: Math.PI,
                        }),
                    ],
                    closed: false,
                },
                { distance: 1e-7 },
            ),
            layer: zero,
        }),
    ],
})
const base = document.entities[0]!.geometry as Line
const post = document.entities[1]!.geometry as Line
const lockedLine = document.entities[4]!.geometry as Line

/** The endpoint the pick at (x, y) snaps to in the drawing, with optional extra curves. */
function snapped(
    { x, y, tolerance }: Vector2 & { tolerance: number },
    extra: readonly Curve[] = [],
) {
    return findSnap(
        { document, extra, types: [endpointSnap] },
        { point: { x, y }, tolerance },
    )?.point
}

/** A snap type that finds the same points whatever the curves. */
function pointsAt(...points: Vector2[]): SnapType {
    return { kind: 'endpoint', trigger: 'point', points: () => points }
}

describe('snap engine', () => {
    it('gives the snap types the curves near the pick on shown layers, locked ones included, then the extra curves', () => {
        const seen: (readonly Curve[])[] = []
        const recording: SnapType = {
            kind: 'endpoint',
            trigger: 'point',
            points: (curves) => {
                seen.push(curves)

                return []
            },
        }
        const extra = line([0, 0], [1, 1])
        const targets = { document, extra: [extra], types: [recording] }

        findSnap(targets, { point: { x: 2, y: 0 }, tolerance: 1.5 })
        findSnap(targets, { point: { x: 25, y: 0.5 }, tolerance: 1 })

        expect(seen).toStrictEqual([
            [base, extra],
            [lockedLine, extra],
        ])
    })

    it('snaps to the nearest point of any type, and on a tie to the earlier type', () => {
        const pick = { point: { x: 100, y: 100 }, tolerance: 2 }
        const near = { x: 101, y: 100 }
        const tied = { x: 99, y: 100 }
        const far = { x: 100, y: 101.5 }
        const snap = (...types: SnapType[]) =>
            findSnap({ document, extra: [], types }, pick)?.point

        expect(snap(pointsAt(far), pointsAt(near))).toBe(near)
        expect(snap(pointsAt(near), pointsAt(tied))).toBe(near)
        expect(snap(pointsAt(tied), pointsAt(near))).toBe(tied)
    })

    it('takes points under a tenth of the tolerance apart as one spot, where the earlier type wins', () => {
        const pick = { point: { x: 100, y: 100 }, tolerance: 2 }
        const near = { x: 100.5, y: 100 }
        const sameSpot = { x: 100.65, y: 100 }
        const apart = { x: 100.75, y: 100 }
        const snap = (...types: SnapType[]) =>
            findSnap({ document, extra: [], types }, pick)?.point

        expect(snap(pointsAt(sameSpot), pointsAt(near))).toBe(sameSpot)
        expect(snap(pointsAt(near), pointsAt(sameSpot))).toBe(near)
        expect(snap(pointsAt(apart), pointsAt(near))).toBe(near)
        expect(snap(pointsAt(sameSpot, near))).toBe(near)
    })

    it('chooses the nearest point of the preferred type at the spot, within reach of the pick', () => {
        const pick = { point: { x: 0, y: 0 }, tolerance: 10 }
        const crossing = { x: 9.5, y: 0 }
        const outside = { x: 10.1, y: 0 }
        const atLimit = { x: 10, y: 0 }
        const closer = { x: 9.8, y: 0 }
        const snap = (...ends: Vector2[]) =>
            findSnap(
                {
                    document,
                    extra: [],
                    types: [pointsAt(...ends), pointsAt(crossing)],
                },
                pick,
            )?.point

        expect(snap(outside)).toBe(crossing)
        expect(snap(outside, atLimit)).toBe(atLimit)
        expect(snap(atLimit, closer)).toBe(closer)
    })

    it('gives the kind of the point it snaps to, and snaps to nothing with no snap types on', () => {
        const pick = { point: { x: 10.3, y: 0.4 }, tolerance: 1 }

        expect(
            findSnap({ document, extra: [], types: [endpointSnap] }, pick),
        ).toEqual({ kind: 'endpoint', point: base.end })
        expect(
            findSnap({ document, extra: [], types: [] }, pick),
        ).toBeUndefined()
    })
})

describe('snapping by touching a curve', () => {
    const ring = document.entities[5]!.geometry as Circle
    const bend = document.entities[6]!.geometry as Arc
    const halo = document.entities[8]!.geometry as Circle
    const hook = document.entities[9]!.geometry as Polyline
    const [hookLine, hookArc] = hook.segments as [Line, Arc]

    /** The snap at (x, y) with the given types on. */
    function touched(
        { x, y, tolerance }: Vector2 & { tolerance: number },
        types: readonly SnapType[] = [centerSnap],
    ) {
        return findSnap(
            { document, extra: [], types },
            { point: { x, y }, tolerance },
        )
    }

    it('gives a curve-triggered type one piece at a time, the drawing’s before the extra curves', () => {
        const seen: (readonly Curve[])[] = []
        const recording: SnapType = {
            kind: 'center',
            trigger: 'curve',
            points: (curves) => {
                seen.push(curves)

                return []
            },
        }
        const extra = line([0, 0], [1, 1])

        findSnap(
            { document, extra: [extra], types: [recording] },
            { point: { x: 110, y: 0.3 }, tolerance: 1 },
        )

        expect(seen).toStrictEqual([[hookLine], [hookArc], [extra]])
    })

    it('snaps to the center of the circle or arc the pointer touches, however far the center is', () => {
        expect(touched({ x: 40, y: 2.3, tolerance: 0.5 })).toEqual({
            kind: 'center',
            point: ring.center,
        })
        expect(touched({ x: 40, y: 2.3, tolerance: 0.5 })?.point).toBe(
            ring.center,
        )
        expect(touched({ x: 63.6, y: 3.6, tolerance: 0.5 })?.point).toBe(
            bend.center,
        )
    })

    it('snaps to nothing at the center itself, off the curve', () => {
        expect(touched({ x: 40.5, y: 0.5, tolerance: 1 })).toBeUndefined()
        expect(touched({ x: 60, y: 0, tolerance: 1 })).toBeUndefined()
    })

    it('takes the nearest curve the pointer touches, and on a tie the first in drawing order', () => {
        expect(touched({ x: 42.1, y: 0, tolerance: 1 })?.point).toBe(
            ring.center,
        )
        expect(touched({ x: 42.4, y: 0, tolerance: 1 })?.point).toBe(
            halo.center,
        )
        expect(touched({ x: 42.25, y: 0, tolerance: 1 })?.point).toBe(
            ring.center,
        )
    })

    it('counts each polyline segment on its own: only an arc segment has a center', () => {
        expect(touched({ x: 105, y: 0.2, tolerance: 1 })).toBeUndefined()
        expect(touched({ x: 115.3, y: 5, tolerance: 1 })?.point).toBe(
            hookArc.center,
        )
    })

    it('lets a point snap in reach win over a touched curve, whatever the order of the types', () => {
        const nearEnd = { x: 65, y: 0.3, tolerance: 1 }

        expect(touched(nearEnd)?.point).toBe(bend.center)
        expect(touched(nearEnd, [centerSnap, endpointSnap])).toEqual({
            kind: 'endpoint',
            point: { x: 65, y: 0 },
        })
        expect(
            touched({ x: 63.6, y: 3.6, tolerance: 1 }, [
                centerSnap,
                midpointSnap,
            ])?.kind,
        ).toBe('midpoint')
    })
})

describe('intersection snap', () => {
    /** The snap at (x, y) with the extra curves over the drawing. */
    function crossed(
        { x, y, tolerance }: Vector2 & { tolerance: number },
        {
            extra,
            types = [intersectionSnap],
        }: { extra: readonly Curve[]; types?: readonly SnapType[] },
    ) {
        return findSnap(
            { document, extra, types },
            { point: { x, y }, tolerance },
        )
    }

    it('keeps the endpoint beside a crossing when another endpoint is closer to the pointer elsewhere', () => {
        const horizontal = line([-100, 0], [5.5, 0])
        const vertical = line([5, -30], [5, 120])
        const other = line([-5.3, 1], [-5.3, 100])
        const types = [endpointSnap, intersectionSnap]
        const pick = { point: { x: 0, y: 0 }, tolerance: 10 }
        const snap = (...extra: Curve[]) =>
            findSnap({ document: empty, extra, types }, pick)

        const expected = { kind: 'endpoint', point: horizontal.end }

        expect(snap(horizontal, vertical)).toEqual(expected)
        expect(snap(horizontal, vertical, other)).toEqual(expected)
    })

    it('snaps to where the running command’s segments cross the drawing, on shown layers only', () => {
        const extra = [line([2, -4], [2, 4])]

        expect(crossed({ x: 2.2, y: 0.3, tolerance: 0.5 }, { extra })).toEqual({
            kind: 'intersection',
            point: { x: 2, y: 0 },
        })
        expect(
            crossed({ x: 2, y: 1, tolerance: 0.5 }, { extra }),
        ).toBeUndefined()
        expect(
            crossed({ x: 2, y: -1, tolerance: 0.5 }, { extra }),
        ).toBeUndefined()
    })

    it('snaps to nothing between two touched curves that cross out of reach', () => {
        const extra = [line([0, 0.1], [10, -0.1])]

        expect(crossed({ x: 1, y: 0, tolerance: 1 }, { extra })).toBeUndefined()
        expect(
            crossed({ x: 4.8, y: 0, tolerance: 1 }, { extra })?.point,
        ).toEqual({ x: 5, y: 0 })
    })

    it('wins over the center of a circle it lies on', () => {
        const extra = [line([40, 1], [40, 5])]
        const types = [centerSnap, intersectionSnap]

        expect(
            crossed({ x: 40.2, y: 2.2, tolerance: 0.5 }, { extra, types }),
        ).toEqual({ kind: 'intersection', point: { x: 40, y: 2 } })
        expect(
            crossed({ x: 38, y: 0.1, tolerance: 0.5 }, { extra, types })?.kind,
        ).toBe('center')
    })

    it('gives the exact end of a line where it meets an arc, not their crossing next to it', () => {
        const straight = line([200, 0], [210, 0])
        // Rounded coordinates put the arc a billionth too low, so it crosses the line beside its end.
        const fillet = createArc({
            center: { x: 210, y: 10 - 1e-9 },
            radius: 10,
            startAngle: -Math.PI / 2 - 1e-3,
            sweep: Math.PI / 2,
        })
        const extra = [straight, fillet]
        const [beside] = intersectionSnap.points(extra, {
            point: straight.end,
            tolerance: 1,
        })
        const pick = { ...beside!, tolerance: 1 }

        expect(beside!.x).toBeLessThan(209.9999)
        expect(crossed(pick, { extra })?.point).toEqual(beside)
        expect(
            crossed(pick, { extra, types: [endpointSnap, intersectionSnap] })
                ?.point,
        ).toBe(straight.end)
    })
})

describe('endpoint snap', () => {
    it('gives the exact endpoint nearest the pick within the tolerance', () => {
        expect(snapped({ x: 10.3, y: 0.4, tolerance: 1 })).toBe(base.end)
        expect(snapped({ x: 10, y: 2, tolerance: 2 })).toBe(post.start)
        expect(snapped({ x: 0.2, y: -0.2, tolerance: 1 })).toBe(base.start)
    })

    it('counts an endpoint exactly at the tolerance, and gives a tie to the first in drawing order', () => {
        expect(snapped({ x: 11, y: 0, tolerance: 1 })).toBe(base.end)
        expect(snapped({ x: 11, y: 0, tolerance: 0.99 })).toBeUndefined()
        expect(snapped({ x: 10, y: 1.5, tolerance: 2 })).toBe(base.end)
    })

    it('snaps to nothing away from endpoints, including along a line or on a circle', () => {
        expect(snapped({ x: 5, y: 0.2, tolerance: 1 })).toBeUndefined()
        expect(snapped({ x: 10.8, y: 0.8, tolerance: 1 })).toBeUndefined()
        expect(snapped({ x: 42, y: 0, tolerance: 1 })).toBeUndefined()
        expect(
            findSnap(
                { document: empty, extra: [], types: [endpointSnap] },
                { point: { x: 0, y: 0 }, tolerance: 1 },
            ),
        ).toBeUndefined()
    })

    it('snaps to the ends of arcs and to every polyline vertex', () => {
        const end = snapped({ x: 60.2, y: 5.1, tolerance: 1 })

        expect(end!.x).toBeCloseTo(60, 12)
        expect(end!.y).toBeCloseTo(5, 12)
        expect(snapped({ x: 65.3, y: 0.2, tolerance: 1 })).toEqual({
            x: 65,
            y: 0,
        })
        expect(snapped({ x: 63.6, y: 3.6, tolerance: 1 })).toBeUndefined()
        expect(snapped({ x: 90.4, y: 0.3, tolerance: 1 })).toEqual({
            x: 90,
            y: 0,
        })
        expect(snapped({ x: 90, y: 9.6, tolerance: 1 })).toEqual({
            x: 90,
            y: 10,
        })
    })

    it('skips hidden and frozen layers but snaps to locked ones', () => {
        expect(snapped({ x: 0, y: 0.9, tolerance: 1 })).toBe(base.start)
        expect(snapped({ x: 0, y: -0.95, tolerance: 1 })).toBe(base.start)
        expect(snapped({ x: 5, y: 0.95, tolerance: 0.5 })).toBeUndefined()
        expect(snapped({ x: 20.5, y: 0, tolerance: 1 })).toEqual({
            x: 20,
            y: 0,
        })
    })

    it('snaps to the extra curves too, after the drawing on a tie', () => {
        const extra = line([10, 0], [15, 5])

        expect(snapped({ x: 15.2, y: 5, tolerance: 1 }, [extra])).toBe(
            extra.end,
        )
        expect(snapped({ x: 10, y: 0.1, tolerance: 1 }, [extra])).toBe(base.end)
        expect(snapped({ x: 15.2, y: 5, tolerance: 1 })).toBeUndefined()
    })
})
