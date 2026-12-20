import { describe, expect, it } from 'vitest'
import { drawSnapMarker } from '../snap-marker'

describe('snap marker', () => {
    it('outlines a 10-pixel square centered on the nearest pixel to an endpoint', () => {
        const calls: unknown[][] = []
        const context = {
            lineWidth: 0,
            strokeStyle: '',
            strokeRect: (...rect: number[]) =>
                calls.push([...rect, context.lineWidth, context.strokeStyle]),
        }

        drawSnapMarker(context as unknown as CanvasRenderingContext2D, {
            kind: 'endpoint',
            point: { x: 40.3, y: 20.7 },
        })

        expect(calls).toEqual([[35, 16, 10, 10, 2, '#f2c94c']])
    })
})
