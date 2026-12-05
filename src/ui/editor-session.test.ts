import { describe, expect, it } from 'vitest'
import { type CommandInput } from '../commands/command'
import {
    selectEntities,
    sendInput,
    startCommand,
    type CommandSession,
} from '../commands/command-session'
import { lineCommand } from '../commands/line-command'
import { createLine } from '../geometry/curve'
import {
    clickViewport,
    createEditorSession,
    sessionScene,
} from './editor-session'

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** LINE started on a new drawing, after the given points. */
function drawing(points: readonly CommandInput[]): CommandSession {
    return points.reduce(
        sendInput,
        startCommand(createEditorSession('editor'), lineCommand),
    )
}

describe('editor session', () => {
    it('starts an empty millimeter drawing with no command running', () => {
        const session = createEditorSession('editor')

        expect(session.active).toBeUndefined()
        expect(session.history).toMatchObject({
            capacity: 100,
            undoStack: [],
            redoStack: [],
        })
        expect(session.history.document).toMatchObject({
            units: 'millimeters',
            entities: [],
            modelTolerance: { distance: 1e-6 },
        })
        expect(session.ids.namespace).toBe('editor')
    })

    it('gives each new drawing its own ID namespace by default', () => {
        const { namespace } = createEditorSession().ids

        expect(namespace).toMatch(/^[0-9a-f-]{36}$/)
        expect(createEditorSession().ids.namespace).not.toBe(namespace)
    })

    it('draws the committed lines with the running command’s accepted ones, and its preview', () => {
        const committed = sendInput(drawing([point(0, 0), point(5, 0)]), {
            kind: 'enter',
        })
        const running = [point(5, 0), point(5, 5)].reduce(
            sendInput,
            startCommand(committed, lineCommand),
        )
        const scene = sessionScene(running)

        expect(scene.curves).toEqual([
            createLine({ x: 0, y: 0 }, { x: 5, y: 0 }),
            createLine({ x: 5, y: 0 }, { x: 5, y: 5 }),
        ])
        expect(scene.preview({ x: 9, y: 9 })).toEqual([
            { type: 'line', start: { x: 5, y: 5 }, end: { x: 9, y: 9 } },
        ])
        expect(sessionScene(committed).preview({ x: 9, y: 9 })).toEqual([])
    })
    it('highlights the selected entities', () => {
        const committed = sendInput(
            drawing([point(0, 0), point(5, 0), point(5, 5)]),
            { kind: 'enter' },
        )
        const [, second] = committed.history.document.entities

        expect(sessionScene(committed).selected).toEqual([])
        expect(
            sessionScene(selectEntities(committed, [second!.id])).selected,
        ).toEqual([createLine({ x: 5, y: 0 }, { x: 5, y: 5 })])
    })

    it('selects the entity under a click with no command running, or nothing on empty space', () => {
        const committed = sendInput(
            drawing([point(0, 0), point(5, 0), point(5, 5)]),
            { kind: 'enter' },
        )
        const [first, second] = committed.history.document.entities
        const clicked = clickViewport(committed, {
            point: { x: 5.5, y: 3 },
            tolerance: 1,
        })

        expect(clicked.selection).toEqual([second!.id])
        expect(
            clickViewport(clicked, { point: { x: 2, y: 0.2 }, tolerance: 1 })
                .selection,
        ).toEqual([first!.id])
        expect(
            clickViewport(clicked, { point: { x: 2, y: 3 }, tolerance: 1 })
                .selection,
        ).toEqual([])
    })

    it('gives a click to the running command as a point', () => {
        const running = drawing([point(0, 0)])
        const clicked = clickViewport(running, {
            point: { x: 0, y: 0.5 },
            tolerance: 1,
        })

        expect(clicked.lastPoint).toEqual({ x: 0, y: 0.5 })
        expect(clicked.selection).toEqual([])
        expect(clicked.active?.command).toBe(lineCommand)
    })
})
