import { describe, expect, it } from 'vitest'
import { createHistory, undoHistory } from '../../document/history/history'
import { createEmptyDocument } from '../../document/model/document'
import { createIdState } from '../../document/model/id'
import { type Polyline } from '../../geometry/curves/curve'
import { segmentEndpoints } from '../../geometry/curves/segment'
import { createCommandRegistry } from '../command-registry'
import {
    commandPrompt,
    createCommandSession,
    escapeCommand,
    type CommandSession,
} from '../command-session'
import { lineCommand } from '../line-command'
import { plineCommand } from '../pline-command'
import { submitTypedInput } from '../typed-input'

const { document, nextIdState } = createEmptyDocument(
    createIdState('pline', 0),
    { modelTolerance: { distance: 0.001 } },
)
const registry = createCommandRegistry([lineCommand, plineCommand])

/** PLINE started on an empty drawing, after each typed text; an empty text is Enter. */
function typePline(
    texts: readonly string[],
    drawing = document,
): CommandSession {
    const history = createHistory(drawing, {
        capacity: 10,
        highWaterRevision: 0,
    })

    return ['PL', ...texts].reduce(
        (session, text) => submitTypedInput(session, { text, registry }),
        createCommandSession(history, nextIdState),
    )
}

/** The drawing's polylines: whether each is closed, and its segments as [x1, y1, x2, y2]. */
function polylinesOf(session: CommandSession) {
    return session.history.document.entities.map(({ geometry }) => {
        const { closed, segments } = geometry as Polyline

        return {
            closed,
            segments: segments.map((segment) => {
                const { start, end } = segmentEndpoints(segment)

                return [start.x, start.y, end.x, end.y]
            }),
        }
    })
}

const corner = ['0,0', '10,0', '10,5']
const cornerSegments = [
    [0, 0, 10, 0],
    [10, 0, 10, 5],
]

describe('PLINE command', () => {
    it.each([
        { key: 'Enter', end: (texts: string[]) => typePline([...texts, '']) },
        {
            key: 'Escape',
            end: (texts: string[]) => escapeCommand(typePline(texts)),
        },
    ])('keeps the segments as one open polyline on $key', ({ end }) => {
        const ended = end(corner)
        const { entities } = ended.history.document

        expect(ended.active).toBeUndefined()
        expect(polylinesOf(ended)).toEqual([
            { closed: false, segments: cornerSegments },
        ])
        expect(entities[0]).toMatchObject(document.defaults)
        expect(ended.history.undoStack).toHaveLength(1)
        expect(undoHistory(ended.history).document.entities).toEqual([])
        expect(polylinesOf(end(['0,0', '10,0']))[0]?.segments).toHaveLength(1)
    })

    it('changes nothing when it ends before the first segment', () => {
        for (const texts of [[], ['3,4'], ['3,4', '5,5', 'U']]) {
            for (const ended of [
                typePline([...texts, '']),
                escapeCommand(typePline(texts)),
            ]) {
                expect(ended.active).toBeUndefined()
                expect(ended.history.undoStack).toEqual([])
            }
        }
    })

    it('closes back to the first point as one undo step', () => {
        const closed = typePline([...corner, 'C'])

        expect(closed.active).toBeUndefined()
        expect(polylinesOf(closed)).toEqual([
            { closed: true, segments: [...cornerSegments, [10, 5, 0, 0]] },
        ])
        expect(closed.history.undoStack).toHaveLength(1)
        expect(undoHistory(closed.history).document.entities).toEqual([])
    })

    it.each(['0,0', '0.0006,-0.0006'])(
        'closes without an extra segment when the last point, %s, is already on the first',
        (last) => {
            expect(polylinesOf(typePline([...corner, last, 'c']))).toEqual([
                { closed: true, segments: [...cornerSegments, [10, 5, 0, 0]] },
            ])
        },
    )

    it('closes an already completed loop without collapsing the last segment to a line of zero length', () => {
        const closed = typePline([...corner, '0,0', '0,0.0005', 'C'])

        expect(polylinesOf(closed)).toEqual([
            { closed: true, segments: [...cornerSegments, [10, 5, 0, 0]] },
        ])
        expect(closed.history.undoStack).toHaveLength(1)
    })

    it('takes back one point at a time, down to the first', () => {
        const back = typePline([...corner, 'U'])

        expect(back.active?.step.base).toEqual({ x: 10, y: 0 })
        expect(polylinesOf(typePline([...corner, 'U', '20,0', '']))).toEqual([
            {
                closed: false,
                segments: [
                    [0, 0, 10, 0],
                    [10, 0, 20, 0],
                ],
            },
        ])
        expect(
            polylinesOf(
                typePline([...corner, 'u', 'undo', 'U', '1,1', '2,1', '']),
            ),
        ).toEqual([{ closed: false, segments: [[1, 1, 2, 1]] }])
    })

    it('measures relative input from the point Undo goes back to, also in the next command', () => {
        const drawn = typePline([...corner, 'U', '@0,7', ''])
        const next = typePline([...corner, 'U', '', 'PL', '@1,1'])

        expect(polylinesOf(drawn)[0]?.segments[1]).toEqual([10, 0, 10, 7])
        expect(next.active?.step.base).toEqual({ x: 11, y: 1 })
    })

    it('restores the relative origin when Undo removes the first vertex', () => {
        const fresh = typePline(['10,15', 'U', '@1,2'])
        const previous = typePline([
            '0,0',
            '4,5',
            '',
            'PL',
            '10,15',
            '12,18',
            'U',
            'U',
            '',
            'L',
            '@1,2',
        ])

        expect(fresh.active?.step.base).toEqual({ x: 1, y: 2 })
        expect(previous.active?.step.base).toEqual({ x: 5, y: 7 })
    })

    it('offers Undo from the first point and Close from the second segment', () => {
        const prompts = ['', '0,0', '10,0', '10,5'].map((_, count) =>
            commandPrompt(typePline(corner.slice(0, count))),
        )

        expect(prompts).toEqual([
            'Specify first point:',
            'Specify next point or [Undo]:',
            'Specify next point or [Undo]:',
            'Specify next point or [Close/Undo]:',
        ])
    })

    it('refuses an option it does not offer yet and keeps waiting', () => {
        const picked = typePline(['0,0', '10,0'])
        const refused = typePline(['0,0', '10,0', 'C'])

        expect(refused.message).toMatch(/^Enter a point as /)
        expect(commandPrompt(refused)).toBe(commandPrompt(picked))
        expect(typePline(['U']).message).toMatch(/^Enter a point as /)
    })

    it('shows the accepted segments and previews the next one', () => {
        const { step } = typePline(corner).active!

        expect(step.kept?.entities?.creates).toHaveLength(1)
        expect(step.preview?.({ x: 3, y: 9 })).toEqual([
            { type: 'line', start: { x: 10, y: 5 }, end: { x: 3, y: 9 } },
        ])
        expect(typePline(['0,0']).active?.step.kept).toBeUndefined()
    })

    it('refuses the last point again, points beyond the limits, and a locked layer', () => {
        const [layer] = document.layers
        const locked = { ...document, layers: [{ ...layer!, locked: true }] }

        expect(typePline(['1,2', '1,2']).message).toBe(
            'The next point must differ from the last one.',
        )
        expect(typePline(['1e16,0']).message).toBe(
            'Points must be within ±1e+15 drawing units.',
        )
        expect(typePline([], locked).message).toMatch(/is locked\.$/)
        expect(typePline([], locked).active).toBeUndefined()
    })
})
