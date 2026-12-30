import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { admitDocument } from '../../document/admission/document-admission'
import {
    createHistory,
    undoHistory,
    type DocumentHistory,
} from '../../document/history/history'
import { createIdState } from '../../document/model/id'
import { type DrawingDocument } from '../../document/model/schema'
import { createLine } from '../../geometry/curves/curve'
import { type Vector2 } from '../../geometry/math/vector'
import {
    type Command,
    type CommandContext,
    type CommandInput,
    type CommandOption,
    type CommandStep,
    type DocumentChanges,
    type NewEntity,
} from '../command'
import {
    canRedo,
    canUndo,
    commandPrompt,
    createCommandSession,
    escapeCommand,
    IDLE_PROMPT,
    READ_ONLY_MESSAGE,
    redoSession,
    selectEntities,
    sendInput,
    startCommand,
    undoSession,
    type CommandSession,
} from '../command-session'

const { document, nextIdState } = createEmptyDocument(
    createIdState('commands', 0),
    { modelTolerance: { distance: 0.001 } },
)
const enter: CommandInput = { kind: 'enter' }

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** Each picked point after the first adds a line from the previous one, like LINE. */
function pickPoint(
    drawing: DrawingDocument,
    { lines, last }: { lines: readonly NewEntity[]; last?: Vector2 },
): CommandStep {
    const created: DocumentChanges | undefined =
        lines.length > 0 ? { entities: { creates: lines } } : undefined

    return {
        prompt: last === undefined ? 'First point:' : 'Next point:',
        kept: created,
        accept(input) {
            if (input.kind !== 'point') {
                return { kind: 'done', changes: created }
            }

            if (last === undefined) {
                return {
                    kind: 'next',
                    step: pickPoint(drawing, { lines, last: input.point }),
                }
            }

            if (last.x === input.point.x && last.y === input.point.y) {
                return { kind: 'rejected', message: 'Pick a different point.' }
            }

            const line: NewEntity = {
                ...drawing.defaults,
                geometry: createLine(last, input.point),
            }

            return {
                kind: 'next',
                step: pickPoint(drawing, {
                    lines: [...lines, line],
                    last: input.point,
                }),
            }
        },
    }
}

const segments: Command = {
    name: 'Segments',
    alias: 'SG',
    start: ({ document: drawing }) => ({
        kind: 'next',
        step: pickPoint(drawing, { lines: [] }),
    }),
}

const marker: Command = {
    name: 'Marker',
    alias: 'MK',
    start: ({ document: drawing }) => ({
        kind: 'next',
        step: {
            prompt: `Marker after ${drawing.entities.length} lines:`,
            accept: () => ({ kind: 'done' }),
        },
    }),
}

/** A fresh session over the drawing, with room for ten undo steps. */
function session(drawing = document): CommandSession {
    return createCommandSession(
        createHistory(drawing, { capacity: 10, highWaterRevision: 0 }),
        nextIdState,
    )
}

/** Feeds the inputs to the session in order. */
function send(
    current: CommandSession,
    inputs: readonly CommandInput[],
): CommandSession {
    return inputs.reduce(sendInput, current)
}

/** The start points of the drawing's lines. */
function lineStarts(history: DocumentHistory): Vector2[] {
    return history.document.entities.map(({ geometry }) =>
        geometry.type === 'line' ? geometry.start : { x: NaN, y: NaN },
    )
}

describe('command session', () => {
    it('waits for a command with the idle prompt and ignores input', () => {
        const idle = session()

        expect(commandPrompt(idle)).toBe(IDLE_PROMPT)
        expect(idle.active).toBeUndefined()
        expect(sendInput(idle, point(1, 2))).toBe(idle)
        expect(sendInput(idle, enter)).toBe(idle)
    })

    it('shows the prompt of each step as the command moves on', () => {
        const started = startCommand(session(), segments)
        const picked = sendInput(started, point(0, 0))

        expect(started.active?.command).toBe(segments)
        expect(commandPrompt(started)).toBe('First point:')
        expect(commandPrompt(picked)).toBe('Next point:')
        expect(picked.history).toBe(started.history)
    })

    it('keeps the step on rejected input and shows the message until the next input', () => {
        const picked = send(startCommand(session(), segments), [point(0, 0)])
        const rejected = sendInput(picked, point(0, 0))
        const moved = sendInput(rejected, point(5, 0))

        expect(rejected.message).toBe('Pick a different point.')
        expect(rejected.active).toBe(picked.active)
        expect(moved.message).toBeUndefined()
        expect(commandPrompt(moved)).toBe('Next point:')
    })

    it('commits a finished command as one undo step through a change set', () => {
        const start = session()
        const done = send(startCommand(start, segments), [
            point(0, 0),
            point(5, 0),
            point(5, 5),
            enter,
        ])

        expect(done.active).toBeUndefined()
        expect(commandPrompt(done)).toBe(IDLE_PROMPT)
        expect(lineStarts(done.history)).toEqual([
            { x: 0, y: 0 },
            { x: 5, y: 0 },
        ])
        expect(done.history.document.revision).toBe(1)
        expect(done.history.undoStack).toHaveLength(1)
        expect(undoHistory(done.history).document).toEqual(
            start.history.document,
        )
    })

    it('leaves the document alone when a command finishes without changes', () => {
        const start = session()

        expect(send(startCommand(start, segments), [enter]).history).toBe(
            start.history,
        )
        expect(send(startCommand(start, marker), [enter]).history).toBe(
            start.history,
        )
    })

    it('commits what the step keeps on Escape as one undo step', () => {
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            point(5, 5),
            point(9, 9),
        ])
        const escaped = escapeCommand(drawn)

        expect(escaped.active).toBeUndefined()
        expect(lineStarts(escaped.history)).toEqual([
            { x: 0, y: 0 },
            { x: 5, y: 0 },
            { x: 5, y: 5 },
        ])
        expect(escaped.history.undoStack).toHaveLength(1)
    })

    it('discards the command on Escape when its step keeps nothing', () => {
        const start = session()
        const picked = send(startCommand(start, segments), [point(0, 0)])
        const escaped = escapeCommand(picked)

        expect(escaped.active).toBeUndefined()
        expect(escaped.history).toBe(start.history)
        expect(escapeCommand(start)).toEqual(start)
    })

    it('runs one command at a time, ending the running one as Escape does', () => {
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            point(7, 7),
        ])
        const switched = startCommand(drawn, marker)
        const restarted = startCommand(sendInput(switched, enter), segments)
        const redrawn = send(startCommand(drawn, segments), [
            point(1, 1),
            point(2, 2),
            enter,
        ])

        expect(switched.active?.command).toBe(marker)
        expect(commandPrompt(switched)).toBe('Marker after 2 lines:')
        expect(lineStarts(switched.history)).toEqual([
            { x: 0, y: 0 },
            { x: 5, y: 0 },
        ])
        expect(switched.history.undoStack).toHaveLength(1)
        expect(restarted.history).toBe(switched.history)
        expect(commandPrompt(restarted)).toBe('First point:')
        expect(redrawn.message).toBeUndefined()
        expect(lineStarts(redrawn.history)).toEqual([
            { x: 0, y: 0 },
            { x: 5, y: 0 },
            { x: 1, y: 1 },
        ])
        expect(redrawn.history.undoStack).toHaveLength(2)
    })

    it('remembers the last accepted point and the last started command', () => {
        const started = startCommand(session(), segments)
        const picked = send(started, [point(1, 2), point(3, 4)])
        const rejected = sendInput(picked, point(3, 4))
        const done = sendInput(rejected, enter)
        const switched = startCommand(done, marker)

        expect(started.lastPoint).toBeUndefined()
        expect(started.lastCommand).toBe(segments)
        expect(picked.lastPoint).toEqual({ x: 3, y: 4 })
        expect(rejected.lastPoint).toEqual({ x: 3, y: 4 })
        expect(done.lastPoint).toEqual({ x: 3, y: 4 })
        expect(done.lastCommand).toBe(segments)
        expect(undoSession(done).lastPoint).toEqual({ x: 3, y: 4 })
        expect(switched.lastCommand).toBe(marker)
        expect(switched.lastPoint).toEqual({ x: 3, y: 4 })
    })

    it('lists the options after the prompt, and goes back to the last point an option leaves', () => {
        const back: CommandOption = { name: 'Back', key: 'B' }
        const stop: CommandOption = { name: 'Stop', key: 'S' }
        const at = (base?: Vector2): CommandStep => ({
            prompt: 'Point:',
            base,
            options: base === undefined ? [] : [back, stop],
            accept: (input) => ({
                kind: 'next',
                step: at(input.kind === 'point' ? input.point : { x: 1, y: 2 }),
            }),
        })
        const command: Command = {
            name: 'Path',
            alias: 'PA',
            start: () => ({ kind: 'next', step: at() }),
        }
        const started = startCommand(session(), command)
        const picked = send(started, [point(7, 8)])
        const returned = send(picked, [{ kind: 'option', option: back }])

        expect(commandPrompt(started)).toBe('Point:')
        expect(commandPrompt(picked)).toBe('Point or [Back/Stop]:')
        expect(picked.lastPoint).toEqual({ x: 7, y: 8 })
        expect(returned.lastPoint).toEqual({ x: 1, y: 2 })
    })

    it('gives new entities the next IDs and never reuses them', () => {
        const draw = (from: CommandSession) =>
            send(startCommand(from, segments), [
                point(0, 0),
                point(5, 0),
                point(5, 5),
                enter,
            ])
        const first = draw(session())
        const second = draw(undoSession(first))
        const ids = (from: CommandSession) =>
            from.history.document.entities.map(({ id }) => id)

        expect(ids(first)).toEqual(['entity:commands:2', 'entity:commands:3'])
        expect(first.ids).toEqual({ namespace: 'commands', nextSequence: 4 })
        expect(ids(second)).toEqual(['entity:commands:4', 'entity:commands:5'])
        expect(second.ids.nextSequence).toBe(6)
        expect(escapeCommand(startCommand(first, segments)).ids).toBe(first.ids)
    })

    it('undoes and redoes whole commands only while no command runs', () => {
        const start = session()
        const drawn = send(startCommand(start, segments), [
            point(0, 0),
            point(5, 0),
            point(5, 5),
            enter,
        ])
        const undone = undoSession(drawn)
        const redone = redoSession(undone)
        const running = startCommand(undone, segments)

        expect([canUndo(start), canRedo(start)]).toEqual([false, false])
        expect(undoSession(start)).toBe(start)
        expect(redoSession(start)).toBe(start)
        expect([canUndo(drawn), canRedo(drawn)]).toEqual([true, false])
        expect(undone.history.document).toEqual(start.history.document)
        expect([canUndo(undone), canRedo(undone)]).toEqual([false, true])
        expect(redone.history.document).toEqual(drawn.history.document)
        expect([canUndo(redone), canRedo(redone)]).toEqual([true, false])
        expect(undone.ids).toBe(drawn.ids)
        expect([canUndo(running), canRedo(running)]).toEqual([false, false])
        expect(redoSession(running)).toBe(running)
        expect(undoSession(startCommand(drawn, segments)).history).toBe(
            drawn.history,
        )
    })

    it('clears the message when it undoes', () => {
        const refused = {
            ...send(startCommand(session(), segments), [
                point(0, 0),
                point(5, 0),
                enter,
            ]),
            message: 'Earlier refusal.',
        }

        expect(undoSession(refused).message).toBeUndefined()
    })

    it('ends the command with a message when the document refuses its changes', () => {
        const locked = admitDocument({
            ...document,
            layers: [{ ...document.layers[0]!, locked: true }],
        })
        const start = session(locked)
        const drawn = send(startCommand(start, segments), [
            point(0, 0),
            point(5, 0),
        ])
        const finished = sendInput(drawn, enter)
        const switched = startCommand(drawn, marker)

        expect(finished.active).toBeUndefined()
        expect(finished.history).toBe(start.history)
        expect(finished.message).toMatch(/locked/i)
        expect(finished.ids).toBe(start.ids)
        expect(escapeCommand(drawn)).toEqual(finished)
        expect(switched.history).toBe(start.history)
        expect(switched.message).toBe(finished.message)
        expect(switched.active?.command).toBe(marker)
    })

    it('lets errors other than document refusals through', () => {
        const broken: Command = {
            name: 'Broken',
            alias: 'BR',
            start: () => ({
                kind: 'next',
                step: {
                    prompt: 'Any input:',
                    accept: () => ({
                        kind: 'done',
                        changes: {
                            entities: {
                                get creates(): never {
                                    throw new TypeError('Broken command.')
                                },
                            },
                        },
                    }),
                },
            }),
        }

        expect(() => sendInput(startCommand(session(), broken), enter)).toThrow(
            TypeError,
        )
    })
    it('selects entities only while no command runs, and clears the message', () => {
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            enter,
        ])
        const { id } = drawn.history.document.entities[0]!
        const selected = selectEntities({ ...drawn, message: 'Earlier.' }, [id])
        const running = startCommand(drawn, segments)

        expect(session().selection).toEqual([])
        expect(selected.selection).toEqual([id])
        expect(selected.message).toBeUndefined()
        expect(selectEntities(selected, []).selection).toEqual([])
        expect(selectEntities(running, [id])).toBe(running)
    })

    it('hands the selection to the started command and clears it', () => {
        const contexts: CommandContext[] = []
        const inspector: Command = {
            name: 'Inspector',
            alias: 'IN',
            start: (context) => {
                contexts.push(context)

                return { kind: 'done' }
            },
        }
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            enter,
        ])
        const { id } = drawn.history.document.entities[0]!
        const started = startCommand(selectEntities(drawn, [id]), inspector)

        expect(contexts).toEqual([
            { document: drawn.history.document, selection: [id] },
        ])
        expect(started.selection).toEqual([])
        expect(started.active).toBeUndefined()
        expect(started.lastCommand).toBe(inspector)
        expect(started.history).toBe(drawn.history)
    })

    it('commits a command done at start as one undo step, or shows why it refused to start', () => {
        const remover: Command = {
            name: 'Remover',
            alias: 'RM',
            start: ({ selection }) =>
                selection.length === 0
                    ? { kind: 'rejected', message: 'Nothing to remove.' }
                    : {
                          kind: 'done',
                          changes: { entities: { deletes: selection } },
                      },
        }
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            point(5, 5),
            enter,
        ])
        const { id } = drawn.history.document.entities[0]!
        const removed = startCommand(selectEntities(drawn, [id]), remover)
        const refused = startCommand(drawn, remover)

        expect(lineStarts(removed.history)).toEqual([{ x: 5, y: 0 }])
        expect(removed.history.undoStack).toHaveLength(2)
        expect(removed.message).toBeUndefined()
        expect(refused.message).toBe('Nothing to remove.')
        expect(refused.active).toBeUndefined()
        expect(refused.history).toBe(drawn.history)
        expect(refused.lastCommand).toBe(remover)
    })

    it('refuses every command in a read-only drawing, but still selects', () => {
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            enter,
        ])
        const { id } = drawn.history.document.entities[0]!
        const viewed = selectEntities({ ...drawn, readOnly: true }, [id])
        const refused = startCommand(viewed, segments)

        expect(session().readOnly).toBe(false)
        expect(viewed.selection).toEqual([id])
        expect(refused.message).toBe(READ_ONLY_MESSAGE)
        expect(refused.active).toBeUndefined()
        expect(refused.history).toBe(drawn.history)
        expect(refused.selection).toEqual([id])
    })

    it('clears the selection when it undoes or redoes', () => {
        const drawn = send(startCommand(session(), segments), [
            point(0, 0),
            point(5, 0),
            enter,
        ])
        const { id } = drawn.history.document.entities[0]!
        const undone = undoSession(selectEntities(drawn, [id]))

        expect(undone.selection).toEqual([])
        expect(redoSession(selectEntities(undone, [id])).selection).toEqual([])
    })
})
