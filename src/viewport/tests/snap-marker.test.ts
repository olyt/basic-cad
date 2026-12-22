import { describe, expect, it } from 'vitest'
import { FULL_TURN } from '../../geometry/math/angle'
import { drawSnapMarker, type SnapMarker } from '../snap-marker'

/** The drawing calls a marker makes, each stroke with the line width and color it used. */
function drawn(marker: SnapMarker): unknown[][] {
    const calls: unknown[][] = []
    const record =
        (name: string) =>
        (...args: number[]) =>
            calls.push([name, ...args])
    const context = {
        lineWidth: 0,
        strokeStyle: '',
        strokeRect: (...rect: number[]) =>
            calls.push([
                'strokeRect',
                ...rect,
                context.lineWidth,
                context.strokeStyle,
            ]),
        beginPath: record('beginPath'),
        moveTo: record('moveTo'),
        lineTo: record('lineTo'),
        closePath: record('closePath'),
        arc: record('arc'),
        stroke: () =>
            calls.push(['stroke', context.lineWidth, context.strokeStyle]),
    }

    drawSnapMarker(context as unknown as CanvasRenderingContext2D, marker)

    return calls
}

describe('snap marker', () => {
    it('outlines a 10-pixel square centered on the nearest pixel to an endpoint', () => {
        expect(
            drawn({ kind: 'endpoint', point: { x: 40.3, y: 20.7 } }),
        ).toEqual([['strokeRect', 35, 16, 10, 10, 2, '#f2c94c']])
    })

    it('outlines a 10-pixel triangle pointing up on the nearest pixel to a midpoint', () => {
        expect(
            drawn({ kind: 'midpoint', point: { x: 40.3, y: 20.7 } }),
        ).toEqual([
            ['beginPath'],
            ['moveTo', 40, 16],
            ['lineTo', 45, 26],
            ['lineTo', 35, 26],
            ['closePath'],
            ['stroke', 2, '#f2c94c'],
        ])
    })

    it('draws a 10-pixel diagonal cross on the nearest pixel to an intersection', () => {
        expect(
            drawn({ kind: 'intersection', point: { x: 40.3, y: 20.7 } }),
        ).toEqual([
            ['beginPath'],
            ['moveTo', 35, 16],
            ['lineTo', 45, 26],
            ['moveTo', 45, 16],
            ['lineTo', 35, 26],
            ['stroke', 2, '#f2c94c'],
        ])
    })

    it('outlines a 10-pixel circle on the nearest pixel to a center', () => {
        expect(drawn({ kind: 'center', point: { x: 40.3, y: 20.7 } })).toEqual([
            ['beginPath'],
            ['arc', 40, 21, 5, 0, FULL_TURN],
            ['stroke', 2, '#f2c94c'],
        ])
    })
})
