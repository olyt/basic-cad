import { captureDocumentRevision, markSaved } from '@/document/save-markers'
import { type DrawingDocument } from '@/document/schema'
import { writeDxf } from '@/dxf-io/dxf-writer'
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

type SaveResult =
    { readonly baseline: SaveBaseline } | { readonly report: ImportReport }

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

function saveFailure(
    target: { name: string; download: boolean },
    messages: readonly string[],
): SaveResult {
    const notes = messages.map((message) => ({
        kind: 'unsupported' as const,
        message,
    }))

    return {
        report: {
            title: `Can't save ${target.name}`,
            summary: target.download
                ? 'Nothing was downloaded.'
                : 'The drawing could not be saved.',
            sections: reportSections(notes),
        },
    }
}

/** Capture one revision before opening the picker. Cancelling leaves the current destination alone. */
export async function saveDrawing(
    request: SaveRequest,
): Promise<SaveResult | undefined> {
    const { document, baseline, destination } = request
    const target = {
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

        // Show the picker during the user gesture, before serializing a large drawing.
        const file =
            typeof destination === 'function'
                ? await destination(target.name)
                : destination

        if (!target.download && file === undefined) {
            return undefined
        }

        target.name = file?.name ?? target.name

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
        return saveFailure(target, [String(error)])
    }
}
