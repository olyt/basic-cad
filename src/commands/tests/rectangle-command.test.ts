import { describe, expect, it } from 'vitest'
import { createHistory, undoHistory } from '../../document/history/history'
import { createEmptyDocument } from '../../document/model/document'
import { createIdState } from '../../document/model/id'
import { type Vector2 } from '../../geometry/math/vector'
import { createCommandRegistry } from '../command-registry'
import {
    commandPrompt,
    createCommandSession,
    escapeCommand,
    type CommandSession,
} from '../command-session'
import { rectangleCommand } from '../rectangle-command'
import { submitTypedInput } from '../typed-input'

const { document, nextIdState } = createEmptyDocument(
    createIdState('rectangle', 0),
    { modelTolerance: { distance: 0.001 } },
)
const registry = createCommandRegistry([rectangleCommand])

/** RECTANGLE started on an empty drawing, after each typed text; an empty text is Enter. */
function typeRectangle(
    texts: readonly string[],
    drawing = document,
): CommandSession {
    const history = createHistory(drawing, {
        capacity: 10,
        highWaterRevision: 0,
    })
    const aim = () => ({ x: 7, y: 7 })

    return ['REC', ...texts].reduce(
        (session, text) => submitTypedInput(session, { text, registry, aim }),
        createCommandSession(history, nextIdState),
    )
}

/** The lines from each corner to the next and back to the first. */
function sidesThrough(corners: readonly Vector2[]) {
    return corners.map((start, index) => ({
        type: 'line',
        start,
        end: corners[(index + 1) % corners.length],
    }))
}

describe('RECTANGLE command', () => {
    it('draws one closed polyline from two corners as one undo step', () => {
        const drawn = typeRectangle(['0,0', '@100,60'])
        const { entities } = drawn.history.document

        expect(drawn.active).toBeUndefined()
        expect(entities).toHaveLength(1)
        expect(entities[0]).toMatchObject(document.defaults)
        expect(entities[0]?.geometry).toEqual({
            type: 'polyline',
            closed: true,
            segments: sidesThrough([
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 100, y: 60 },
                { x: 0, y: 60 },
            ]),
        })
        expect(drawn.history.undoStack).toHaveLength(1)
        expect(undoHistory(drawn.history).document.entities).toEqual([])
    })

    it.each([
        { opposite: '-4.7,9.3', x: -4.7, y: 9.3 },
        { opposite: '-4.7,-9.3', x: -4.7, y: -9.3 },
        { opposite: '4.7,-9.3', x: 4.7, y: -9.3 },
    ])(
        'uses the typed coordinates exactly toward $opposite',
        ({ opposite, x, y }) => {
            const { entities } = typeRectangle(['0.1,0.2', opposite]).history
                .document

            expect(entities[0]?.geometry).toMatchObject({
                segments: sidesThrough([
                    { x: 0.1, y: 0.2 },
                    { x, y: 0.2 },
                    { x, y },
                    { x: 0.1, y },
                ]),
            })
        },
    )

    it('changes nothing when it ends before the second corner', () => {
        for (const texts of [[], ['3,4']]) {
            for (const ended of [
                typeRectangle([...texts, '']),
                escapeCommand(typeRectangle(texts)),
            ]) {
                expect(ended.active).toBeUndefined()
                expect(ended.history.undoStack).toEqual([])
            }
        }
    })

    it('asks for each corner and previews the rectangle once it has an area', () => {
        const started = typeRectangle([])
        const picked = typeRectangle(['1,2'])
        const { step } = picked.active!

        expect(commandPrompt(started)).toBe('Specify first corner:')
        expect(started.active?.step.preview).toBeUndefined()
        expect(commandPrompt(picked)).toBe('Specify opposite corner:')
        expect(step.preview?.({ x: 5, y: 9 })).toEqual(
            sidesThrough([
                { x: 1, y: 2 },
                { x: 5, y: 2 },
                { x: 5, y: 9 },
                { x: 1, y: 9 },
            ]),
        )
        expect(step.preview?.({ x: 5, y: 2 })).toEqual([])
    })

    it.each(['1,2', '1,9', '5,2', '1.0009,9', '5,2.0009'])(
        'refuses %s as the corner opposite 1,2 and keeps waiting',
        (opposite) => {
            const refused = typeRectangle(['1,2', opposite])

            expect(refused.message).toBe(
                'The corners must differ in both X and Y.',
            )
            expect(commandPrompt(refused)).toBe('Specify opposite corner:')
        },
    )

    it('refuses corners beyond the limits, and a locked layer', () => {
        const [layer] = document.layers
        const locked = { ...document, layers: [{ ...layer!, locked: true }] }
        const outside = 'Points must be within ±1e+15 drawing units.'

        expect(typeRectangle(['1e16,0']).message).toBe(outside)
        expect(typeRectangle(['0,0', '5,1e16']).message).toBe(outside)
        expect(typeRectangle([], locked).message).toMatch(/is locked\.$/)
        expect(typeRectangle([], locked).active).toBeUndefined()
    })

    it('leaves the opposite corner free of ortho, so a typed distance is refused', () => {
        const refused = typeRectangle(['0,0', '50'])

        expect(refused.active?.step.base).toBeUndefined()
        expect(refused.message).toMatch(/^A distance can't be used here\./)
        expect(commandPrompt(refused)).toBe('Specify opposite corner:')
    })
})
