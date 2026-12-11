import { type CommandSession } from '../commands/command-session'
import { importDxfBytes, type DxfImportResult } from '../dxf-io/import-drawing'
import { decodeText } from '../file-io/text-codec'
import { MODEL_TOLERANCE, openEditorSession } from './editor-session'
import { importReport, type ImportReport } from './import-report'

/** A picked file's import report, and a session over its drawing if it can be edited. */
export interface PickedDrawing {
    readonly report: ImportReport
    readonly session?: CommandSession
}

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

/** Reads a picked file, leaving the current drawing alone. */
export async function readDrawing(file: File): Promise<PickedDrawing> {
    const result = await importFile(file)
    const report = importReport(file.name, result)

    if (result.decision !== 'editable') {
        return { report }
    }

    return {
        report,
        session: openEditorSession(result.document, result.idState),
    }
}
