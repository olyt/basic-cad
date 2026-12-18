import { type CommandSession } from '@/commands/command-session'
import {
    importDxfBytes,
    type DxfImportResult,
} from '@/dxf-io/import/import-drawing'
import { decodeText } from '@/file-io/text-codec'
import {
    MODEL_TOLERANCE,
    openCopySession,
    openEditorSession,
    openReadOnlySession,
} from '@/ui/editor/editor-session'
import {
    importReport,
    newDrawingReport,
    type ImportReport,
    type PreviewedFile,
} from './import-report'

/** A note shown above a drawing that came from a file, with a button that shows `opens`. */
export interface DrawingNotice {
    readonly message: string
    readonly button: string
    readonly opens: PickedDrawing
}

/** What comes with an opened drawing: its notice, and the name its copies download under. */
export interface DrawingDetails {
    readonly notice?: DrawingNotice
    readonly fileName?: string
}

/** A report to show; going ahead opens the session, if any, with its details. */
export interface PickedDrawing extends DrawingDetails {
    readonly report: ImportReport
    readonly session?: CommandSession
}

const READ_ONLY_NOTICE =
    "Read-only preview. Content basic-cad doesn't support isn't shown, and nothing can be edited."

/** Imports a DXF file, rejecting one that can't be read. */
async function importFile(file: File): Promise<DxfImportResult> {
    try {
        return importDxfBytes(new Uint8Array(await file.arrayBuffer()), {
            fileName: file.name,
            namespace: crypto.randomUUID(),
            modelTolerance: MODEL_TOLERANCE,
            codec: decodeText,
        })
    } catch (error) {
        return {
            decision: 'reject',
            entities: [],
            notes: [{ kind: 'unsupported', message: String(error) }],
        }
    }
}

/** What a preview shows, as a new untitled drawing whose notice keeps the import report. */
function importedDrawing(preview: PreviewedFile): PickedDrawing {
    const report = newDrawingReport(preview)

    return {
        report,
        session: openCopySession(preview.document),
        notice: {
            message: `Untitled drawing imported from ${preview.fileName}. Content basic-cad doesn't support was left out.`,
            button: 'Import report',
            opens: { report: { ...report, action: undefined } },
        },
    }
}

/** A read-only preview, whose notice offers to import it as a new drawing. */
function previewDrawing(
    report: ImportReport,
    preview: PreviewedFile,
): PickedDrawing {
    return {
        report,
        session: openReadOnlySession(preview.document),
        notice: {
            message: READ_ONLY_NOTICE,
            button: 'Import as new drawing',
            opens: importedDrawing(preview),
        },
    }
}

/** Reads a picked file, leaving the current drawing alone. */
export async function readDrawing(file: File): Promise<PickedDrawing> {
    const result = await importFile(file)
    const report = importReport(file.name, result)

    if (result.decision === 'editable') {
        const session = openEditorSession(result.document, result.idState)

        return { report, session, fileName: file.name }
    }

    if (result.document === undefined) {
        return { report }
    }

    const { document, notes } = result

    return previewDrawing(report, { fileName: file.name, document, notes })
}
