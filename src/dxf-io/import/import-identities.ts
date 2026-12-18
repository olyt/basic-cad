import { type DxfImportNote } from './import-note'
import {
    attributeTokens,
    handleKey,
    handleOf,
    sectionRecords,
    type DxfRecord,
} from '../raw/inventory'
import { type DxfIssue } from '../raw/issue'
import { quoted, type DxfToken } from '../raw/tokenize'

const PHYSICAL_SECTIONS = new Set(['TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS'])
const SUBCLASSES = new Map<string, readonly string[]>([
    ['LINE', ['AcDbEntity', 'AcDbLine']],
    ['ARC', ['AcDbEntity', 'AcDbCircle', 'AcDbArc']],
    ['CIRCLE', ['AcDbEntity', 'AcDbCircle']],
    ['LWPOLYLINE', ['AcDbEntity', 'AcDbPolyline']],
    ['LAYER', ['AcDbSymbolTableRecord', 'AcDbLayerTableRecord']],
    ['LTYPE', ['AcDbSymbolTableRecord', 'AcDbLinetypeTableRecord']],
])

export function subclassNotes(record: DxfRecord): readonly DxfIssue[] {
    const allowed = SUBCLASSES.get(record.type)
    const notes: DxfIssue[] = []

    if (allowed === undefined) {
        return notes
    }

    let insideSubclass = false

    for (const token of attributeTokens(record.tokens)) {
        if (token.code === 100) {
            insideSubclass = true

            if (allowed.includes(String(token.value))) {
                continue
            }

            notes.push({
                kind: 'unsupported',
                code: 100,
                line: token.line,
                message: `Unqualified ${record.type} subclass ${quoted(String(token.value))}.`,
            })
        } else if (insideSubclass && token.code === 5) {
            notes.push({
                kind: 'unsupported',
                code: 5,
                line: token.line,
                message: 'Source handle appears in subclass data.',
            })
        }
    }

    return notes
}

function identityProblem(
    token: DxfToken,
    seen: Map<string, number>,
): string | undefined {
    const key = handleKey(token.value)
    const validLength =
        typeof token.value === 'string' && token.value.length <= 16
    const isNonzero = key !== undefined && key !== '0'

    if (!isNonzero || !validLength) {
        return 'Source handle must be a nonzero hexadecimal number of at most 16 digits.'
    }

    const earlier = seen.get(key)

    if (earlier !== undefined) {
        return `Duplicate source handle ${quoted(String(token.value))}. Its first occurrence is on line ${earlier}.`
    }

    seen.set(key, token.line)

    return undefined
}

function handleNotes(
    record: DxfRecord,
    seen: Map<string, number>,
): DxfImportNote[] {
    const code = record.type === 'DIMSTYLE' ? 105 : 5
    const notes: DxfImportNote[] = []
    let found = false

    for (const token of attributeTokens(record.tokens)) {
        if (token.code === 100) {
            break
        }

        if (token.code !== code) {
            continue
        }

        const problem = identityProblem(token, seen)
        const message =
            problem ??
            (found ? 'Record declares multiple source handles.' : undefined)

        if (message !== undefined) {
            notes.push({
                kind: 'unsupported',
                code,
                recordType: record.type,
                handle: String(token.value),
                line: token.line,
                message,
            })
        }

        found = true
    }

    return notes
}

export function qualifyRecordIdentities(
    tokens: readonly DxfToken[],
): readonly DxfImportNote[] {
    const seen = new Map<string, number>()
    const notes: DxfImportNote[] = []

    for (const { section, record } of sectionRecords(tokens)) {
        if (!PHYSICAL_SECTIONS.has(section) || record.type === 'ENDTAB') {
            continue
        }

        for (const issue of handleNotes(record, seen)) {
            notes.push(issue)
        }

        if (record.type === 'LAYER' || record.type === 'LTYPE') {
            const source = { recordType: record.type, ...handleOf(record) }

            for (const issue of subclassNotes(record)) {
                notes.push({ ...issue, ...source })
            }
        }
    }

    return notes
}
