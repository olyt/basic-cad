import { type DrawingDocument } from '../document/schema'
import { writeDxf } from '../dxf-io/dxf-writer'
import { downloadDxf } from '../file-io/download'
import { reportSections, type ImportReport } from './import-report'
import { recordDownload, type SaveBaseline } from './unsaved-changes'

const UNTITLED = 'untitled.dxf'

/** The drawing to save, its save baseline, and the name of the file it came from, if it has one. */
export interface SaveAsRequest {
    readonly document: DrawingDocument
    readonly baseline: SaveBaseline
    readonly fileName?: string
}

/** The baseline after the download, or the report on why nothing was downloaded. */
export type SaveAsResult =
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

/** Reports errors from the writer or the browser before a download starts. */
function saveFailure(
    fileName: string,
    messages: readonly string[],
): SaveAsResult {
    const notes = messages.map((message) => ({
        kind: 'unsupported' as const,
        message,
    }))

    return {
        report: {
            title: `Can't save ${fileName}`,
            summary: 'Nothing was downloaded.',
            sections: reportSections(notes),
        },
    }
}

/** Writes the drawing as R2000 DXF and hands it to the browser as a download named after its file, or untitled. */
export function saveAsDownload(request: SaveAsRequest): SaveAsResult {
    const { document, baseline } = request
    const fileName = dxfName(request.fileName)

    try {
        const written = writeDxf({
            ...document,
            currentLayerId: document.defaults.layerId,
        })

        if (written.kind === 'rejected') {
            return saveFailure(
                fileName,
                written.rejections.map(({ message }) => message),
            )
        }

        downloadDxf(fileName, written.text)
    } catch (error) {
        return saveFailure(fileName, [String(error)])
    }

    return { baseline: recordDownload(baseline, { document, fileName }) }
}
