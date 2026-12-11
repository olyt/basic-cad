import { type CommandSession } from '../commands/command-session'
import { importDxfBytes, type DxfImportResult } from '../dxf-io/import-drawing'
import { decodeText } from '../file-io/text-codec'
import {
    MODEL_TOLERANCE,
    openEditorSession,
    openReadOnlySession,
} from './editor-session'
import { importReport, type ImportReport } from './import-report'

/** A picked file's import report, and a session over its drawing if it can be opened. */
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

/** The session to open an imported drawing in: editable, read-only for a preview, or none when there is no drawing. */
function sessionFor(result: DxfImportResult): CommandSession | undefined {
    if (result.decision === 'editable') {
        return openEditorSession(result.document, result.idState)
    }

    if (result.document === undefined) {
        return undefined
    }

    return openReadOnlySession(result.document)
}

/** Reads a picked file, leaving the current drawing alone. */
export async function readDrawing(file: File): Promise<PickedDrawing> {
    const result = await importFile(file)
    const session = sessionFor(result)
    const report = importReport(file.name, result)

    return session === undefined ? { report } : { report, session }
}
