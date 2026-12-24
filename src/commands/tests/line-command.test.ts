import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { createHistory, undoHistory } from '../../document/history/history'
import { createIdState, parseId } from '../../document/model/id'
import { type Line } from '../../geometry/curves/curve'
import { type Vector2 } from '../../geometry/math/vector'
import { type CommandInput } from '../command'
import {
    commandPrompt,
    createCommandSession,
    escapeCommand,
    sendInput,
    startCommand,
    type CommandSession,
} from '../command-session'
import { lineCommand } from '../line-command'

const { document, nextIdState } = createEmptyDocument(
    createIdState('line', 0),
    { modelTolerance: { distance: 0.001 } },
)
const zero = document.layers[0]!
const walls = { ...zero, name: 'Walls', id: parseId('layer', 'layer:walls:0') }
const defaults = { ...document.defaults, layerId: walls.id }
const enter: CommandInput = { kind: 'enter' }

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** LINE started on an empty drawing, after the given inputs. */
function drawLine(
    inputs: readonly CommandInput[],
    drawing = document,
): CommandSession {
    const history = createHistory(drawing, {
        capacity: 10,
        highWaterRevision: 0,
    })

    return inputs.reduce(
        sendInput,
        startCommand(createCommandSession(history, nextIdState), lineCommand),
    )
}

/** The drawing's line segments as [start, end] pairs. */
function segmentsOf(session: CommandSession): number[][][] {
    return session.history.document.entities.map(({ geometry }) => {
        const { start, end } = geometry as Line

        return [
            [start.x, start.y],
            [end.x, end.y],
        ]
    })
}

/** What the running step previews with the pointer there. */
function previewAt(session: CommandSession, pointer: Vector2) {
    return session.active?.step.preview?.(pointer)
}

const triangle = [point(0, 0), point(10, 0), point(10, 5), point(0, 0)]
const triangleSegments = [
    [
        [0, 0],
        [10, 0],
    ],
    [
        [10, 0],
        [10, 5],
    ],
    [
        [10, 5],
        [0, 0],
    ],
]

describe('LINE command', () => {
    it('is named Line with the alias L', () => {
        expect(lineCommand).toMatchObject({ name: 'Line', alias: 'L' })
    })

    it('asks for the first point, then for each next point', () => {
        expect(commandPrompt(drawLine([]))).toBe('Specify first point:')
        expect(commandPrompt(drawLine([point(0, 0)]))).toBe(
            'Specify next point:',
        )
        expect(commandPrompt(drawLine(triangle))).toBe('Specify next point:')
    })

    it('keeps every segment as a separate line in one undo step on Enter', () => {
        const done = drawLine([...triangle, enter])

        expect(done.active).toBeUndefined()
        expect(segmentsOf(done)).toEqual(triangleSegments)
        expect(done.history.undoStack).toHaveLength(1)
        expect(undoHistory(done.history).document.entities).toEqual([])
    })

    it('keeps the accepted segments on Escape, without the one under the pointer', () => {
        const escaped = escapeCommand(drawLine(triangle))

        expect(escaped.active).toBeUndefined()
        expect(segmentsOf(escaped)).toEqual(triangleSegments)
        expect(escaped.history.undoStack).toHaveLength(1)
    })

    it('changes nothing when it ends before a segment is accepted', () => {
        const ended = [
            drawLine([enter]),
            escapeCommand(drawLine([])),
            escapeCommand(drawLine([point(3, 4)])),
            drawLine([point(3, 4), enter]),
        ]

        for (const session of ended) {
            expect(session.active).toBeUndefined()
            expect(session.history.undoStack).toEqual([])
            expect(session.history.document.revision).toBe(0)
        }
    })

    it('holds the accepted segments as what Escape keeps, until it ends', () => {
        const drawn = drawLine(triangle)

        expect(drawLine([point(0, 0)]).active?.step.kept).toBeUndefined()
        expect(drawn.history.document.entities).toEqual([])
        expect(drawn.active?.step.kept?.entities?.creates).toHaveLength(3)
    })

    it.each([
        { state: 'locked', layer: { ...walls, locked: true } },
        { state: 'hidden', layer: { ...walls, visible: false } },
    ])('refuses to start on a $state current layer', ({ state, layer }) => {
        const drawing = { ...document, defaults, layers: [zero, layer] }
        const session = drawLine([], drawing)

        expect(session.active).toBeUndefined()
        expect(session.message).toBe(`The current layer "Walls" is ${state}.`)
        expect(session.history.document).toEqual(drawing)
        expect(session.ids).toBe(nextIdState)
    })

    it('draws on the current layer even when another layer is locked and hidden', () => {
        const drawing = {
            ...document,
            defaults,
            layers: [{ ...zero, locked: true, visible: false }, walls],
        }
        const done = drawLine([point(0, 0), point(1, 1), enter], drawing)

        expect(done.history.document.entities[0]).toMatchObject({
            ...drawing.defaults,
            id: 'entity:line:2',
        })
    })

    it('draws from the last point, once there is one', () => {
        expect(drawLine([]).active?.step.base).toBeUndefined()
        expect(drawLine([point(1, 2)]).active?.step.base).toEqual({
            x: 1,
            y: 2,
        })
        expect(drawLine([point(1, 2), point(4, 6)]).active?.step.base).toEqual({
            x: 4,
            y: 6,
        })
    })

    it('previews the next segment from the last point to the pointer', () => {
        expect(previewAt(drawLine([]), { x: 4, y: 4 })).toEqual([])
        expect(previewAt(drawLine([point(1, 2)]), { x: 4, y: 6 })).toEqual([
            { type: 'line', start: { x: 1, y: 2 }, end: { x: 4, y: 6 } },
        ])
        expect(previewAt(drawLine(triangle), { x: -2, y: 3 })).toEqual([
            { type: 'line', start: { x: 0, y: 0 }, end: { x: -2, y: 3 } },
        ])
        expect(previewAt(drawLine([point(1, 2)]), { x: 1, y: 2 })).toEqual([])
    })

    it('rejects the last point again and keeps waiting for the next one', () => {
        const picked = drawLine([point(1, 2)])
        const repeated = sendInput(picked, point(1, 2))

        expect(repeated.message).toBe(
            'The next point must differ from the last one.',
        )
        expect(repeated.active?.step).toBe(picked.active?.step)
        expect(
            segmentsOf(sendInput(sendInput(repeated, point(3, 2)), enter)),
        ).toEqual([
            [
                [1, 2],
                [3, 2],
            ],
        ])
    })

    it.each([
        [1e16, 0],
        [0, -1.5e15],
    ])('rejects a point outside the drawing limits at (%d, %d)', (x, y) => {
        const message = 'Points must be within ±1e+15 drawing units.'
        const first = drawLine([point(x, y)])
        const next = drawLine([point(0, 0), point(x, y)])

        expect(first.message).toBe(message)
        expect(commandPrompt(first)).toBe('Specify first point:')
        expect(next.message).toBe(message)
        expect(next.active?.step.kept).toBeUndefined()
    })

    it('accepts points at the drawing limits', () => {
        const done = drawLine([point(-1e15, 1e15), point(1e15, -1e15), enter])

        expect(segmentsOf(done)).toEqual([
            [
                [-1e15, 1e15],
                [1e15, -1e15],
            ],
        ])
    })
})
