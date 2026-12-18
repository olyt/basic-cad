import {
    captureDocumentRevision,
    markSaved,
} from '@/document/history/save-markers'
import { type DrawingDocument } from '@/document/model/schema'
import { writeDxf } from '@/dxf-io/writer/dxf-writer'
import { downloadDxf } from '@/file-io/download'
import { writeDxfFile, type DxfPicker } from '@/file-io/save-file'
import { reportSections, type ImportReport } from './import-report'
import { recordDownload, type SaveBaseline } from './unsaved-changes'

const UNTITLED = 'untitled.dxf'

export interface SaveRequest {
    readonly document: DrawingDocument
    readonly baseline: SaveBaseline
    readonly fileName?: string
    /** A handle for Save, a picker to choose a file, or neither to download. */
    readonly destination?: FileSystemFileHandle | DxfPicker
}

interface SaveFailure {
    readonly report: ImportReport
    /** Whether the failed save may have emptied the only saved copy. */
    readonly savedCopyLost?: boolean
}

type SaveResult = { readonly baseline: SaveBaseline } | SaveFailure

interface SaveTarget {
    name: string
    readonly download: boolean
    /** The file just chosen in the picker, which empties it if it already exists. */
    picked?: FileSystemFileHandle
}

/** Keeps a DXF name as written, replacing other extensions because Open accepts files by content. */
function dxfName(fileName?: string): string {
    const name = fileName?.trim() || UNTITLED

    if (name.toLowerCase().endsWith('.dxf')) {
        return name
    }

    const dot = name.lastIndexOf('.')
    const base = dot > 0 ? name.slice(0, dot) : name

    return base.toLowerCase().endsWith('.dxf') ? base : `${base}.dxf`
}

/** What a failed save left behind. */
function failureSummary({ download, picked }: SaveTarget): string {
    if (download) {
        return 'Nothing was downloaded.'
    }

    return picked
        ? 'The drawing could not be saved. If the file already existed, it may now be empty.'
        : 'The drawing could not be saved.'
}

function saveFailure(
    target: SaveTarget,
    messages: readonly string[],
): SaveFailure {
    const notes = messages.map((message) => ({
        kind: 'unsupported' as const,
        message,
    }))

    return {
        report: {
            title: `Can't save ${target.name}`,
            summary: failureSummary(target),
            sections: reportSections(notes),
        },
    }
}

/** Without a confirmed file, the picked one may be the original the drawing was opened from. */
async function losesSavedCopy(
    picked?: FileSystemFileHandle,
    saved?: FileSystemFileHandle,
): Promise<boolean> {
    if (picked === undefined) {
        return false
    }

    if (saved === undefined) {
        return true
    }

    return saved.isSameEntry(picked).catch(() => true)
}

/** Capture one revision before opening the picker. Cancelling leaves the current destination alone. */
export async function saveDrawing(
    request: SaveRequest,
): Promise<SaveResult | undefined> {
    const { document, baseline, destination } = request
    const picks = typeof destination === 'function'
    const target: SaveTarget = {
        name: dxfName(baseline.file?.name ?? request.fileName),
        download: destination === undefined,
    }

    try {
        const snapshot = captureDocumentRevision(document)

        if (snapshot.documentId !== baseline.markers.documentId) {
            throw new RangeError(
                'The save destination belongs to another drawing.',
            )
        }

        // Choosing an existing file empties it, so the DXF must be ready first.
        const written = writeDxf({
            ...document,
            currentLayerId: document.defaults.layerId,
        })

        if (written.kind === 'rejected') {
            return saveFailure(
                target,
                written.rejections.map(({ message }) => message),
            )
        }

        const file = picks ? await destination(target.name) : destination

        if (!target.download && file === undefined) {
            return undefined
        }

        target.name = file?.name ?? target.name
        target.picked = picks ? file : undefined

        if (file === undefined) {
            downloadDxf(target.name, written.text)

            return {
                baseline: recordDownload(baseline, {
                    document,
                    fileName: target.name,
                }),
            }
        }

        await writeDxfFile(file, written.text)

        const markers = markSaved(baseline.markers, snapshot)

        return { baseline: { ...baseline, markers, file } }
    } catch (error) {
        return {
            ...saveFailure(target, [String(error)]),
            savedCopyLost: await losesSavedCopy(target.picked, baseline.file),
        }
    }
}
