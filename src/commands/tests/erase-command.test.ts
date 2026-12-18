import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { commitHistory, createHistory } from '../../document/history/history'
import { createIdState } from '../../document/model/id'
import { type CommandInput } from '../command'
import {
    createCommandSession,
    redoSession,
    selectEntities,
    sendInput,
    startCommand,
    undoSession,
    type CommandSession,
} from '../command-session'
import { eraseCommand } from '../erase-command'
import { lineCommand } from '../line-command'

const { document, nextIdState } = createEmptyDocument(
    createIdState('erase', 0),
    { modelTolerance: { distance: 0.001 } },
)

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** A drawing with two lines drawn by LINE as one undo step, and no command running. */
function twoLines(): CommandSession {
    const idle = createCommandSession(
        createHistory(document, { capacity: 10, highWaterRevision: 0 }),
        nextIdState,
    )
    const drawing = [point(0, 0), point(5, 0), point(5, 5)].reduce(
        sendInput,
        startCommand(idle, lineCommand),
    )

    return sendInput(drawing, { kind: 'enter' })
}

/** The IDs of the drawing's entities. */
function entityIds({ history }: CommandSession) {
    return history.document.entities.map(({ id }) => id)
}

describe('ERASE', () => {
    it('is started by its name or the alias E', () => {
        expect(eraseCommand).toMatchObject({ name: 'Erase', alias: 'E' })
    })

    it('erases the selected entities as one undo step and clears the selection', () => {
        const drawn = twoLines()
        const [first, second] = entityIds(drawn)
        const erased = startCommand(
            selectEntities(drawn, [first!]),
            eraseCommand,
        )

        expect(entityIds(erased)).toEqual([second])
        expect(erased.history.undoStack).toHaveLength(2)
        expect(erased.selection).toEqual([])
        expect(erased.active).toBeUndefined()
        expect(erased.message).toBeUndefined()
        expect(entityIds(undoSession(erased))).toEqual([first, second])
        expect(entityIds(redoSession(undoSession(erased)))).toEqual([second])
    })

    it('erases every selected entity at once', () => {
        const drawn = twoLines()
        const erased = startCommand(
            selectEntities(drawn, entityIds(drawn)),
            eraseCommand,
        )

        expect(entityIds(erased)).toEqual([])
        expect(erased.history.undoStack).toHaveLength(2)
    })

    it('says to select something first when nothing is selected', () => {
        const drawn = twoLines()
        const refused = startCommand(drawn, eraseCommand)

        expect(refused.message).toBe('Select something to erase first.')
        expect(refused.history).toBe(drawn.history)
        expect(refused.active).toBeUndefined()
    })

    it('refuses entities on a locked layer with a message and leaves them', () => {
        const drawn = twoLines()
        const current = drawn.history.document
        const layer = current.layers[0]!
        const locked = {
            ...drawn,
            history: commitHistory(drawn.history, {
                documentId: current.id,
                baseRevision: current.revision,
                layers: { updates: [{ ...layer, locked: true }] },
            }),
        }
        const refused = startCommand(
            selectEntities(locked, entityIds(locked).slice(0, 1)),
            eraseCommand,
        )

        expect(refused.message).toBe(
            'Entities on locked layers cannot be edited.',
        )
        expect(refused.history).toBe(locked.history)
        expect(entityIds(refused)).toEqual(entityIds(drawn))
    })
})
