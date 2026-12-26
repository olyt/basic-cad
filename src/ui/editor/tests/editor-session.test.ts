import { describe, expect, it } from 'vitest'
import { type CommandInput } from '@/commands/command'
import {
    selectEntities,
    sendInput,
    startCommand,
    type CommandSession,
} from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import { admitDocument } from '@/document/admission/document-admission'
import { allocateId, createIdState } from '@/document/model/id'
import { createCircle, createLine } from '@/geometry/curves/curve'
import {
    clickViewport,
    createEditorSession,
    openCopySession,
    openEditorSession,
    openReadOnlySession,
    prepareForSave,
    sessionScene,
} from '../editor-session'

// Color 7, which BYLAYER on layer 0 gives.
const INK = '#f2f6fa'
const AROUND_ORIGIN = { min: { x: -50, y: -50 }, max: { x: 50, y: 50 } }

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

    it('opens a drawing read-only, with nothing to undo', () => {
        const { document } = drawing([]).history
        const viewed = openReadOnlySession(document)

        expect(createEditorSession('editor').readOnly).toBe(false)
        expect(viewed.readOnly).toBe(true)
        expect(viewed.history.document).toEqual(document)
        expect(viewed.history.undoStack).toEqual([])
    })

    it('opens a copy of a drawing as a new one, with IDs of its own', () => {
        const drawn = sendInput(drawing([point(0, 0), point(5, 0)]), {
            kind: 'enter',
        })
        const { document } = drawn.history
        const copy = openCopySession(document)

        expect(copy.readOnly).toBe(false)
        expect(copy.history.document).toEqual({
            ...document,
            id: expect.not.stringMatching(document.id),
        })
        expect(copy.ids.namespace).not.toBe(drawn.ids.namespace)
        expect(copy.history.undoStack).toEqual([])
    })

    it('gives each new drawing its own ID namespace by default', () => {
        const { namespace } = createEditorSession().ids

        expect(namespace).toMatch(/^[0-9a-f-]{36}$/)
        expect(createEditorSession().ids.namespace).not.toBe(namespace)
    })

    it('ends a point-only LINE without changing history and leaves an idle session alone', () => {
        const running = drawing([point(1, 2)])
        const ready = prepareForSave(running)

        expect(ready.active).toBeUndefined()
        expect(ready.history).toBe(running.history)
        expect(prepareForSave(ready)).toBe(ready)
    })

    it('keeps accepted segments available when preparing the save fails', () => {
        const running = drawing([point(0, 0), point(5, 0)])
        const failed = prepareForSave({
            ...running,
            ids: createIdState('editor', Number.MAX_SAFE_INTEGER),
        })

        expect(failed.message).toMatch(/exhausted/)
        expect(failed.active).toBe(running.active)
        expect(failed.history).toBe(running.history)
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

        expect(scene.content(AROUND_ORIGIN).curves).toEqual([
            { curve: createLine({ x: 0, y: 0 }, { x: 5, y: 0 }), color: INK },
            { curve: createLine({ x: 5, y: 0 }, { x: 5, y: 5 }), color: INK },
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

        expect(sessionScene(committed).content(AROUND_ORIGIN).selected).toEqual(
            [],
        )
        expect(
            sessionScene(selectEntities(committed, [second!.id])).content(
                AROUND_ORIGIN,
            ).selected,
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
    it('snaps to line endpoints only while a command runs, including the segments it has accepted', () => {
        const committed = sendInput(drawing([point(0, 0), point(5, 0)]), {
            kind: 'enter',
        })
        const running = [point(20, 0), point(25, 0)].reduce(
            sendInput,
            startCommand(committed, lineCommand),
        )
        const near = (x: number, y: number) => ({
            point: { x, y },
            tolerance: 1,
        })

        expect(sessionScene(committed).snap(near(5.2, 0.1))).toBeUndefined()
        expect(sessionScene(running).snap(near(5.2, 0.1))).toEqual({
            kind: 'endpoint',
            point: { x: 5, y: 0 },
        })
        expect(sessionScene(running).snap(near(24.6, 0.3))).toEqual({
            kind: 'endpoint',
            point: { x: 25, y: 0 },
        })
    })

    it('snaps to midpoints too, and to the center of a circle the pointer touches', () => {
        const committed = sendInput(drawing([point(0, 0), point(10, 0)]), {
            kind: 'enter',
        })
        const { document } = committed.history
        const { id, nextState } = allocateId('entity', committed.ids)
        const ring = {
            ...document.entities[0]!,
            id,
            geometry: createCircle({ x: 40, y: 0 }, 2),
        }
        const withRing = admitDocument({
            ...document,
            entities: [...document.entities, ring],
        })
        const running = startCommand(
            openEditorSession(withRing, nextState),
            lineCommand,
        )
        const near = (x: number, y: number) => ({
            point: { x, y },
            tolerance: 1,
        })

        expect(sessionScene(running).snap(near(5.2, 0.3))).toEqual({
            kind: 'midpoint',
            point: { x: 5, y: 0 },
        })
        expect(sessionScene(running).snap(near(40, 2.3))).toEqual({
            kind: 'center',
            point: { x: 40, y: 0 },
        })
    })

    it('snaps to where the running command’s segment crosses the drawing, but to endpoints at a corner', () => {
        const committed = sendInput(drawing([point(0, 0), point(10, 0)]), {
            kind: 'enter',
        })
        const running = [point(3, -3), point(3, 4), point(8, 4)].reduce(
            sendInput,
            startCommand(committed, lineCommand),
        )

        expect(
            sessionScene(running).snap({
                point: { x: 3.1, y: -0.2 },
                tolerance: 1,
            }),
        ).toEqual({ kind: 'intersection', point: { x: 3, y: 0 } })
        expect(
            sessionScene(running).snap({
                point: { x: 3.1, y: 3.8 },
                tolerance: 1,
            }),
        ).toEqual({ kind: 'endpoint', point: { x: 3, y: 4 } })
    })

    it('with ortho on, keeps the pointer on the axes through the point a command draws from', () => {
        const session = createEditorSession('editor')
        const started = startCommand(session, lineCommand)
        const running = sendInput(started, point(10, 20))
        const pointer = { x: 13, y: 21 }
        const constrained = (from: CommandSession, ortho: boolean) =>
            sessionScene(from, { ortho, gridSnap: false }).constrain(pointer)

        expect(constrained(running, true)).toEqual({ x: 13, y: 20 })
        expect(constrained(running, false)).toEqual(pointer)
        expect(constrained(started, true)).toEqual(pointer)
        expect(constrained(session, true)).toEqual(pointer)
        expect(sessionScene(running).constrain(pointer)).toEqual(pointer)
    })

    it('with ortho on, leaves the first point of the next line free', () => {
        const committed = sendInput(drawing([point(0, 0), point(5, 0)]), {
            kind: 'enter',
        })
        const next = startCommand(committed, lineCommand)
        const pointer = { x: 9, y: 3 }

        expect(next.lastPoint).toEqual({ x: 5, y: 0 })

        const scene = sessionScene(next, { ortho: true, gridSnap: false })

        expect(scene.constrain(pointer)).toEqual(pointer)
    })

    it('with grid snap on, keeps every point a command asks for on the grid, and leaves the pointer free otherwise', () => {
        const session = createEditorSession('editor')
        const started = startCommand(session, lineCommand)
        const running = sendInput(started, point(3, 4))
        const constrained = (from: CommandSession, gridSnap: boolean) =>
            sessionScene(from, { ortho: false, gridSnap }).constrain({
                x: 13,
                y: 26,
            })

        expect(constrained(started, true)).toEqual({ x: 10, y: 30 })
        expect(constrained(running, true)).toEqual({ x: 10, y: 30 })
        expect(constrained(running, false)).toEqual({ x: 13, y: 26 })
        expect(constrained(session, true)).toEqual({ x: 13, y: 26 })
    })

    it('with grid snap and ortho on, moves along the ortho line in grid steps', () => {
        const { constrain } = sessionScene(drawing([point(3, 4)]), {
            ortho: true,
            gridSnap: true,
        })

        expect(constrain({ x: 18, y: 9 })).toEqual({ x: 20, y: 4 })
        expect(constrain({ x: 9, y: 11 })).toEqual({ x: 3, y: 10 })
    })

    it('starts a segment exactly on the endpoint a click snaps to', () => {
        const committed = sendInput(drawing([point(0, 0), point(0.1, 0.7)]), {
            kind: 'enter',
        })
        const running = startCommand(committed, lineCommand)
        const tolerance = 0.01
        const snapped = sessionScene(running).snap({
            point: { x: 0.1003, y: 0.6998 },
            tolerance,
        })!
        const drawn = sendInput(
            clickViewport(running, { point: snapped.point, tolerance }),
            point(1, 1),
        )
        const ended = sendInput(drawn, { kind: 'enter' })

        expect(ended.history.document.entities[1]!.geometry).toEqual(
            createLine({ x: 0.1, y: 0.7 }, { x: 1, y: 1 }),
        )
    })
    it('gives the extents of the drawing with the running command’s accepted segments', () => {
        const committed = sendInput(drawing([point(0, 0), point(5, 2)]), {
            kind: 'enter',
        })
        const running = [point(-3, 1), point(-3, 4)].reduce(
            sendInput,
            startCommand(committed, lineCommand),
        )

        expect(
            sessionScene(createEditorSession('editor')).extents(),
        ).toBeUndefined()
        expect(sessionScene(committed).extents()).toEqual({
            min: { x: 0, y: 0 },
            max: { x: 5, y: 2 },
        })
        expect(sessionScene(running).extents()).toEqual({
            min: { x: -3, y: 0 },
            max: { x: 5, y: 4 },
        })
    })
})
