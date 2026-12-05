import {
    createCommandSession,
    type CommandSession,
} from '../commands/command-session'
import { createEmptyDocument } from '../document/document'
import { createHistory } from '../document/history'
import { createIdState } from '../document/id'
import { type Scene } from '../viewport/viewport-engine'

const HISTORY_CAPACITY = 100
// Drawing units, so a millionth of a millimeter in a new drawing.
const MODEL_TOLERANCE = 1e-6

/** A session over a new, empty millimeter drawing whose IDs use the namespace. */
export function createEditorSession(
    namespace: string = crypto.randomUUID(),
): CommandSession {
    const { document, nextIdState } = createEmptyDocument(
        createIdState(namespace, 0),
        { modelTolerance: { distance: MODEL_TOLERANCE } },
    )
    const history = createHistory(document, {
        capacity: HISTORY_CAPACITY,
        highWaterRevision: document.revision,
    })

    return createCommandSession(history, nextIdState)
}

/** The drawing's curves with what the running command keeps, and the command's preview. */
export function sessionScene({ history, active }: CommandSession): Scene {
    const kept = active?.step.kept?.entities?.creates ?? []
    const entities = [...history.document.entities, ...kept]

    return {
        curves: entities.map(({ geometry }) => geometry),
        preview: (pointer) => active?.step.preview?.(pointer) ?? [],
    }
}
