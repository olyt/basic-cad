import { watchEffect } from 'vue'
import {
    captureDocumentRevision,
    createSaveMarkers,
    getSaveStatus,
    markExported,
    type SaveMarkers,
} from '@/document/history/save-markers'
import { type DrawingDocument } from '@/document/model/schema'

const APP_NAME = 'basic-cad'

/** The current drawing's save state. The file handle stays outside undo history. */
export interface SaveBaseline {
    readonly markers: SaveMarkers
    readonly startRevision: number
    readonly downloadedAs?: string
    readonly file?: FileSystemFileHandle
}

/** A drawing as it was handed to the browser, and the name of the download. */
export interface DrawingDownload {
    readonly document: DrawingDocument
    readonly fileName: string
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

/** The baseline after a download: it marks the drawing exported, not saved, because the browser may not have stored the file yet. */
export function recordDownload(
    baseline: SaveBaseline,
    { document, fileName }: DrawingDownload,
): SaveBaseline {
    const markers = markExported(
        baseline.markers,
        captureDocumentRevision(document),
    )

    return { ...baseline, markers, downloadedAs: fileName }
}

/** While the drawing is as it was last downloaded, says the download started; it never claims the file is on disk. */
export function downloadStatus(
    document: DrawingDocument,
    { markers, downloadedAs }: SaveBaseline,
): string | undefined {
    const { unexported } = getSaveStatus(document, markers)

    return unexported ? undefined : `Download started: ${downloadedAs}`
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

function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault()
    // Older browsers also require a truthy return value.
    event.returnValue = true
}

/** Listens only while leaving would lose work, so clean drawings stay eligible for the browser's back/forward cache. */
export function useUnloadWarning(losesWork: () => boolean): void {
    watchEffect((onCleanup) => {
        if (!losesWork()) {
            return
        }

        window.addEventListener('beforeunload', warnBeforeUnload)
        onCleanup(() =>
            window.removeEventListener('beforeunload', warnBeforeUnload),
        )
    })
}
