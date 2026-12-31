import { describe, expect, it, vi } from 'vitest'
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
import { submitTypedInput, type TypedInput } from '../typed-input'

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

/** Types each text at the command line and presses Enter after it, with the pointer aiming at a point, if any. */
function typeAiming(
    session: CommandSession,
    { texts, aim }: { texts: readonly string[]; aim?: TypedInput['aim'] },
) {
    return texts.reduce(
        (current, text) => submitTypedInput(current, { text, registry, aim }),
        session,
    )
}

/** Types each text with the pointer outside the drawing. */
function type(session: CommandSession, texts: readonly string[]) {
    return typeAiming(session, { texts })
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
            'Enter a point as x,y, @dx,dy or @distance<angle, or just a distance.',
        )
        expect(typed.active?.step).toBe(picked.active?.step)
        expect(type(typed, ['5,0']).message).toBeUndefined()
    })

    it('places a typed distance from the last point toward the pointer, or away from it when negative', () => {
        const drawn = typeAiming(type(idle(), ['l', '10,20']), {
            texts: ['50', '-10'],
            aim: () => ({ x: 13, y: 24 }),
        })

        expect(linesOf(type(drawn, ['']).history)).toEqual([
            [
                [10, 20],
                [40, 60],
            ],
            [
                [40, 60],
                [46, 68],
            ],
        ])
    })

    it.each([
        { way: 'right', target: { x: 7.3, y: 0.3 }, end: [100.1, 0.3] },
        { way: 'left', target: { x: -7.3, y: 0.3 }, end: [-99.9, 0.3] },
        { way: 'up', target: { x: 0.1, y: 7.3 }, end: [0.1, 100.3] },
        { way: 'down', target: { x: 0.1, y: -7.3 }, end: [0.1, -99.7] },
    ])('goes exactly $way toward a point on the axis', ({ target, end }) => {
        const drawn = typeAiming(type(idle(), ['l', '0.1,0.3']), {
            texts: ['100', ''],
            aim: () => target,
        })

        expect(linesOf(drawn.history)).toEqual([[[0.1, 0.3], end]])
    })

    it('refuses a distance with no point to measure from, even after another command', () => {
        const ended = type(idle(), ['l', '0,0', '5,0', ''])
        const refused = typeAiming(ended, {
            texts: ['l', '50'],
            aim: () => ({ x: 9, y: 9 }),
        })

        expect(ended.lastPoint).toEqual({ x: 5, y: 0 })
        expect(refused.message).toBe(
            "A distance can't be used here. Type a point as x,y or @dx,dy.",
        )
        expect(commandPrompt(refused)).toBe('Specify first point:')
    })

    it.each([
        ['outside the drawing', undefined],
        ['on the last point', { x: 3, y: 4 }],
    ])('refuses a distance with the pointer %s', (_name, target) => {
        const picked = type(idle(), ['l', '3,4'])
        const refused = typeAiming(picked, {
            texts: ['50'],
            aim: () => target,
        })

        expect(refused.message).toBe(
            'Move the pointer over the drawing, away from the last point, to set the direction.',
        )
        expect(refused.active?.step).toBe(picked.active?.step)
    })

    it('holds a distance to the rules of the command', () => {
        const picked = type(idle(), ['l', '0,0'])
        const aim = () => ({ x: 1, y: 0 })

        expect(typeAiming(picked, { texts: ['0'], aim }).message).toBe(
            'The next point must differ from the last one.',
        )
        expect(typeAiming(picked, { texts: ['1e308'], aim }).message).toBe(
            'Points must be within ±1e+15 drawing units.',
        )
    })

    it('looks at the pointer only for a distance', () => {
        const aim = vi.fn(() => ({ x: 1, y: 0 }))
        const picked = typeAiming(idle(), {
            texts: ['l', '0,0', '@5,0', '@5<90', 'x'],
            aim,
        })

        expect(aim).not.toHaveBeenCalled()
        typeAiming(picked, { texts: ['50'], aim })
        expect(aim).toHaveBeenCalledTimes(1)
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
