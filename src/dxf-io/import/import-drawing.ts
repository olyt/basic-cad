import { type IdState } from '../../document/model/id'
import { type DrawingDocument } from '../../document/model/schema'
import { qualifyAuxiliaryContent } from '../auxiliary/auxiliary-report'
import { decodeDxfBytes, type TextCodec } from '../raw/decode-bytes'
import { readDxfDrawingReport, type DxfDrawingReport } from './drawing-report'
import { type DxfReportedEntity } from '../entities/entity-report'
import { readDxfHeader } from '../header/header'
import { qualifyDxfHeader } from '../header/header-profile'
import {
    assembleImportDocument,
    type DxfImportOptions,
} from './import-document'
import { type DxfImportNote } from './import-note'
import { qualifyRecordIdentities } from './import-identities'
import { type UnsupportedItem } from '../raw/inventory'
import { tokenizeDxf } from '../raw/tokenize'

type ImportDecision = 'editable' | 'read-only-preview' | 'reject'
type Report = Extract<DxfDrawingReport, { kind: 'report' }>

interface ImportReport {
    readonly notes: readonly DxfImportNote[]
    readonly entities: readonly DxfReportedEntity[]
}

export type DxfImportResult = ImportReport &
    (
        | {
              readonly decision: Extract<ImportDecision, 'editable'>
              readonly document: DrawingDocument
              readonly idState: IdState
          }
        | {
              readonly decision: Extract<ImportDecision, 'read-only-preview'>
              readonly document?: DrawingDocument
              readonly idState?: never
          }
        | {
              readonly decision: Extract<ImportDecision, 'reject'>
              readonly document?: never
              readonly idState?: never
          }
    )

function rejected(problem: {
    readonly message: string
    readonly line?: number
}): DxfImportResult {
    const { message, line } = problem

    return {
        decision: 'reject',
        entities: [],
        notes: [
            {
                kind: 'unsupported',
                message,
                ...(line !== undefined && { line }),
            },
        ],
    }
}

function inventoryNote(item: UnsupportedItem): DxfImportNote {
    const { line, handle } = item
    const source = { line, ...(handle !== undefined && { handle }) }

    if (item.kind === 'attribute') {
        return {
            ...source,
            kind: 'unsupported',
            recordType: item.record,
            code: item.code,
            message: `Unsupported ${item.record} attribute (group ${item.code}).`,
        }
    }

    return {
        ...source,
        kind: 'unsupported',
        code: 0,
        recordType: item.name,
        message: `Unsupported ${item.kind} "${item.name}".`,
    }
}

function entityNotes(report: Report): DxfImportNote[] {
    return report.entities.flatMap(({ record, handle, issues }) =>
        issues.map((issue) => ({
            ...issue,
            recordType: record.type,
            ...(handle !== undefined && { handle }),
        })),
    )
}

function collectNotes(
    report: Report,
    otherNotes: readonly DxfImportNote[],
): DxfImportNote[] {
    const notes = [...otherNotes, ...entityNotes(report)]

    // The reader's diagnosis or qualified metadata policy takes precedence at the same source group.
    const explained = new Set(notes.map(({ line, code }) => `${line}/${code}`))

    for (const item of report.inventory.unsupported) {
        const code = item.kind === 'attribute' ? item.code : 0

        if (!explained.has(`${item.line}/${code}`)) {
            notes.push(inventoryNote(item))
        }
    }

    for (const { record, handle } of report.missingOwners) {
        notes.push({
            kind: 'metadata',
            code: 330,
            message: 'Source record has no base owner handle.',
            line: record.line,
            recordType: record.type,
            ...(handle !== undefined && { handle }),
        })
    }

    return notes
}

export function importDxfDrawing(
    text: string,
    options: DxfImportOptions,
): DxfImportResult {
    const parsed = tokenizeDxf(text)

    if (parsed.kind === 'error') {
        return rejected(parsed)
    }

    const { tokens } = parsed
    const report = readDxfDrawingReport(tokens, options.modelTolerance)

    if (report.kind === 'error') {
        return rejected(report)
    }

    const header = readDxfHeader(tokens)

    if (header.kind === 'error') {
        return rejected(header)
    }

    const assembled = assembleImportDocument(
        { ...report, header: header.header },
        options,
    )
    const notes = collectNotes(report, [
        ...qualifyDxfHeader(tokens, header.header),
        ...qualifyRecordIdentities(tokens),
        ...qualifyAuxiliaryContent(tokens, report.tables),
        ...assembled.notes,
    ])
    const { entities } = report
    const { document, nextIdState } = assembled

    const qualified = notes.every(({ kind }) => kind !== 'unsupported')
    const editable =
        document !== undefined && nextIdState !== undefined && qualified

    if (editable) {
        return {
            decision: 'editable',
            document,
            idState: nextIdState,
            entities,
            notes,
        }
    }

    if (entities.some(({ value }) => value !== undefined)) {
        return {
            decision: 'read-only-preview',
            ...(document && { document }),
            entities,
            notes,
        }
    }

    return { decision: 'reject', entities, notes }
}

export function importDxfBytes(
    bytes: Uint8Array,
    options: DxfImportOptions & { readonly codec: TextCodec },
): DxfImportResult {
    const decoded = decodeDxfBytes(bytes, options.codec)

    return decoded.kind === 'rejected'
        ? rejected(decoded)
        : importDxfDrawing(decoded.text, options)
}
