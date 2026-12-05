import {
    createCommandSession,
    selectEntities,
    sendInput,
    type CommandSession,
} from '../commands/command-session'
import { createEmptyDocument } from '../document/document'
import { createHistory } from '../document/history'
import { createIdState } from '../document/id'
import { type Curve } from '../geometry/curve'
import { visibleExtents } from '../viewport/extents'
import { pickEntity, type WorldPick } from '../viewport/hit-test'
import { snapToEndpoint } from '../viewport/snap'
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

/** The curves of the selected entities. */
function selectedCurves({ history, selection }: CommandSession): Curve[] {
    const selected = new Set(selection)

    return history.document.entities
        .filter(({ id }) => selected.has(id))
        .map(({ geometry }) => geometry)
}

/** The drawing's curves with what the running command keeps, the selected curves, the command's preview, snapping to endpoints while a command asks for a point, and the extents of what is visible. */
export function sessionScene(session: CommandSession): Scene {
    const { history, active } = session
    const keptEntities = active?.step.kept?.entities?.creates ?? []
    const kept = keptEntities.map(({ geometry }) => geometry)
    const drawn = history.document.entities.map(({ geometry }) => geometry)
    const targets = { document: history.document, extra: kept }

    return {
        curves: [...drawn, ...kept],
        selected: selectedCurves(session),
        preview: (pointer) => active?.step.preview?.(pointer) ?? [],
        snap: (pick) =>
            active === undefined ? undefined : snapToEndpoint(targets, pick),
        extents: () => visibleExtents(history.document, kept),
    }
}

/** A left click in the viewport: a point for the running command, otherwise it selects the entity under it, or nothing. */
export function clickViewport(
    session: CommandSession,
    pick: WorldPick,
): CommandSession {
    if (session.active !== undefined) {
        return sendInput(session, { kind: 'point', point: pick.point })
    }

    const picked = pickEntity(session.history.document, pick)

    return selectEntities(session, picked === undefined ? [] : [picked])
}
