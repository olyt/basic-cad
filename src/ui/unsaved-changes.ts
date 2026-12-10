import { watchEffect } from 'vue'
import {
    createSaveMarkers,
    getSaveStatus,
    type SaveMarkers,
} from '../document/save-markers'
import { type DrawingDocument } from '../document/schema'

const APP_NAME = 'basic-cad'

/** What unsaved changes are measured against: the save markers, and the revision the drawing started at, for one never saved. */
export interface SaveBaseline {
    readonly markers: SaveMarkers
    readonly startRevision: number
}

/** The baseline of a drawing that has just started, with nothing saved. */
export function startBaseline(document: DrawingDocument): SaveBaseline {
    return {
        markers: createSaveMarkers(document),
        startRevision: document.revision,
    }
}

/** Whether the drawing differs from its last save, or from how it started if it was never saved. */
export function hasUnsavedChanges(
    document: DrawingDocument,
    { markers, startRevision }: SaveBaseline,
): boolean {
    const { unsaved } = getSaveStatus(document, markers)
    const neverSaved = markers.lastSaved === null

    return neverSaved ? document.revision !== startRevision : unsaved
}

/** The page title, starred while there are unsaved changes. */
export function pageTitle(unsaved: boolean): string {
    return unsaved ? `* ${APP_NAME}` : APP_NAME
}

/** Keeps the page title starred while there are unsaved changes. */
export function useUnsavedTitle(unsaved: () => boolean): void {
    watchEffect(() => {
        document.title = pageTitle(unsaved())
    })
}
