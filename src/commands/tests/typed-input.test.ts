import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import {
    createHistory,
    type DocumentHistory,
} from '../../document/history/history'
import { createIdState } from '../../document/model/id'
import { type Line } from '../../geometry/curves/curve'
import { type Command } from '../command'
import { createCommandRegistry } from '../command-registry'
import {
    commandPrompt,
    createCommandSession,
    sendInput,
    type CommandSession,
} from '../command-session'
import { lineCommand } from '../line-command'
import { submitTypedInput } from '../typed-input'

const { document, nextIdState } = createEmptyDocument(
    createIdState('typed', 0),
    { modelTolerance: { distance: 0.001 } },
)
const marker: Command = {
    name: 'Marker',
    alias: 'MK',
    start: () => ({
        kind: 'next',
        step: { prompt: 'Marker point:', accept: () => ({ kind: 'done' }) },
    }),
}
const registry = createCommandRegistry([lineCommand, marker])

/** A fresh session with no command running. */
function idle(): CommandSession {
    return createCommandSession(
        createHistory(document, { capacity: 10, highWaterRevision: 0 }),
        nextIdState,
    )
}

/** Types each text at the command line and presses Enter after it. */
function type(session: CommandSession, texts: readonly string[]) {
    return texts.reduce(
        (current, text) => submitTypedInput(current, { text, registry }),
        session,
    )
}

/** The drawing's lines as [start, end] pairs. */
function linesOf(history: DocumentHistory): number[][][] {
    return history.document.entities.map(({ geometry }) => {
        const { start, end } = geometry as Line

        return [
            [start.x, start.y],
            [end.x, end.y],
        ]
    })
}

describe('typed command input', () => {
    it.each(['L', 'l', 'Line', 'LINE', ' l '])(
        'starts LINE from %j',
        (text) => {
            const started = type(idle(), [text])

            expect(started.active?.command).toBe(lineCommand)
            expect(commandPrompt(started)).toBe('Specify first point:')
        },
    )

    it('says when the typed name is not a command', () => {
        const typed = type(idle(), ['circle'])

        expect(typed.active).toBeUndefined()
        expect(typed.message).toBe('Unknown command "circle".')
        expect(type(typed, ['l']).message).toBeUndefined()
    })

    it('repeats the last command on an empty prompt, and does nothing before any', () => {
        const fresh = idle()
        const drawn = type(fresh, ['l', '0,0', '10,0', ''])
        const repeated = type(drawn, [''])

        expect(type(fresh, [''])).toBe(fresh)
        expect(type(fresh, ['  '])).toBe(fresh)
        expect(drawn.active).toBeUndefined()
        expect(repeated.active?.command).toBe(lineCommand)
        expect(type(type(idle(), ['mk', '']), ['']).active?.command).toBe(
            marker,
        )
    })

    it('draws exact lines from absolute, relative and polar input', () => {
        const done = type(idle(), [
            'L',
            '0,0',
            '@100,0',
            '@100<90',
            '@-50,-50',
            '',
        ])

        expect(linesOf(done.history)).toEqual([
            [
                [0, 0],
                [100, 0],
            ],
            [
                [100, 0],
                [100, 100],
            ],
            [
                [100, 100],
                [50, 50],
            ],
        ])
        expect(done.history.undoStack).toHaveLength(1)
    })

    it('measures relative input from the last accepted point, even a clicked one', () => {
        const clicked = sendInput(type(idle(), ['l']), {
            kind: 'point',
            point: { x: 3.5, y: -2 },
        })
        const done = type(clicked, ['@1,1', ''])

        expect(linesOf(done.history)).toEqual([
            [
                [3.5, -2],
                [4.5, -1],
            ],
        ])
    })

    it('starts relative input from the last point of the previous command, or else the origin', () => {
        const first = type(idle(), ['l', '@5,5', '@0,5', ''])
        const second = type(first, ['', '@1,0', '@0,1', ''])

        expect(linesOf(second.history)).toEqual([
            [
                [5, 5],
                [5, 10],
            ],
            [
                [6, 10],
                [6, 11],
            ],
        ])
    })

    it('keeps the last point when input is rejected', () => {
        const picked = type(idle(), ['l', '1,1'])
        const rejected = type(picked, ['1,1'])
        const done = type(rejected, ['@2,0', ''])

        expect(rejected.message).toBe(
            'The next point must differ from the last one.',
        )
        expect(linesOf(done.history)).toEqual([
            [
                [1, 1],
                [3, 1],
            ],
        ])
    })

    it('shows the parser message for text that is not a point and keeps waiting', () => {
        const picked = type(idle(), ['l', '0,0'])
        const typed = type(picked, ['l'])

        expect(typed.message).toBe(
            'Enter a point as x,y, @dx,dy or @distance<angle.',
        )
        expect(typed.active?.step).toBe(picked.active?.step)
        expect(type(typed, ['5,0']).message).toBeUndefined()
    })

    it('ends the running command on an empty prompt, keeping its segments', () => {
        const ended = type(idle(), ['l', '0,0', '5,0', '5,5', ' '])

        expect(ended.active).toBeUndefined()
        expect(ended.history.document.entities).toHaveLength(2)
    })

    it('refuses typed points beyond the drawing limits', () => {
        const typed = type(idle(), ['l', '0,0', '@2e15,0'])

        expect(typed.message).toBe(
            'Points must be within ±1e+15 drawing units.',
        )
        expect(type(idle(), ['l', '@1e308,0', '@1e308,0']).message).toBe(
            'Points must be within ±1e+15 drawing units.',
        )
    })
})
