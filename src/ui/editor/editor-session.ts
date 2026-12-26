import {
    createCommandSession,
    escapeCommand,
    selectEntities,
    sendInput,
    type CommandSession,
} from '@/commands/command-session'
import { createEmptyDocument } from '@/document/model/document'
import { createHistory } from '@/document/history/history'
import { allocateId, createIdState, type IdState } from '@/document/model/id'
import { type DrawingDocument } from '@/document/model/schema'
import { type ModelTolerance } from '@/geometry/math/tolerance'
import { drawingContent } from '@/viewport/drawing-content'
import { visibleExtents } from '@/viewport/extents'
import { centerSnap } from '@/viewport/center-snap'
import { endpointSnap } from '@/viewport/endpoint-snap'
import { gridPoint } from '@/viewport/grid-snap'
import { pickEntity, type WorldPick } from '@/viewport/hit-test'
import { intersectionSnap } from '@/viewport/intersection-snap'
import { midpointSnap } from '@/viewport/midpoint-snap'
import { orthoPoint } from '@/viewport/ortho'
import { findSnap, type SnapType } from '@/viewport/snap'
import { type Scene } from '@/viewport/viewport-engine'

const HISTORY_CAPACITY = 100

/** The snap types that are on, in priority order. */
const SNAP_TYPES: readonly SnapType[] = [
    endpointSnap,
    midpointSnap,
    intersectionSnap,
    centerSnap,
]

/** The drafting modes the user turns on and off, which outlast commands and drawings. */
export interface DraftingModes {
    readonly ortho: boolean
    readonly gridSnap: boolean
}

const NO_MODES: DraftingModes = { ortho: false, gridSnap: false }

// Drawing units, so a millionth of a millimeter in a new drawing.
export const MODEL_TOLERANCE: ModelTolerance = { distance: 1e-6 }

/** A session over a drawing just brought in, with nothing to undo; new entities get IDs from `ids`. */
export function openEditorSession(
    document: DrawingDocument,
    ids: IdState,
): CommandSession {
    const history = createHistory(document, {
        capacity: HISTORY_CAPACITY,
        highWaterRevision: document.revision,
    })

    return createCommandSession(history, ids)
}

/** A session that only shows a drawing: every command is refused. */
export function openReadOnlySession(document: DrawingDocument): CommandSession {
    // Nothing is created in a read-only drawing, so these IDs go unused.
    const ids = createIdState(crypto.randomUUID(), 0)

    return { ...openEditorSession(document, ids), readOnly: true }
}

/** A session over a new drawing with a copy of the document's content under a document ID of its own; new entities get IDs from a namespace of their own. */
export function openCopySession(document: DrawingDocument): CommandSession {
    const { id, nextState } = allocateId(
        'document',
        createIdState(crypto.randomUUID(), 0),
    )

    return openEditorSession({ ...document, id }, nextState)
}

/** A session over a new, empty millimeter drawing whose IDs use the namespace. */
export function createEditorSession(
    namespace: string = crypto.randomUUID(),
): CommandSession {
    const { document, nextIdState } = createEmptyDocument(
        createIdState(namespace, 0),
        { modelTolerance: MODEL_TOLERANCE },
    )

    return openEditorSession(document, nextIdState)
}

/** Finish as on Escape before saving. If the edit fails, keep the command open so its work stays visible. */
export function prepareForSave(session: CommandSession): CommandSession {
    if (session.active === undefined || session.readOnly) {
        return session
    }

    const finished = escapeCommand(session)

    return finished.message === undefined
        ? finished
        : { ...session, message: finished.message }
}

/** The drawing in view with what the running command keeps and the selection, the command's preview, snapping to objects and to the grid while a command asks for a point, ortho from the point it draws from, and the extents of what is visible. */
export function sessionScene(
    session: CommandSession,
    { ortho, gridSnap }: DraftingModes = NO_MODES,
): Scene {
    const { history, active, selection } = session
    const keptEntities = active?.step.kept?.entities?.creates ?? []
    const kept = keptEntities.map(({ geometry }) => geometry)
    const orthoBase = ortho ? active?.step.base : undefined
    const usesGrid = gridSnap && active !== undefined
    const targets = {
        document: history.document,
        extra: kept,
        types: SNAP_TYPES,
    }

    return {
        content: (bounds) =>
            drawingContent(history.document, {
                bounds,
                drafts: keptEntities,
                selection,
            }),
        preview: (pointer) => active?.step.preview?.(pointer) ?? [],
        snap: (pick) =>
            active === undefined ? undefined : findSnap(targets, pick),
        constrain: (pointer) => {
            const target = usesGrid ? gridPoint(pointer) : pointer

            return orthoBase === undefined
                ? target
                : orthoPoint(orthoBase, { pointer, target })
        },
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
