import { qualifiedObjects } from './auxiliary-objects'
import {
    attributeGroups,
    handleKey,
    handleOf,
    sectionRecords,
    type DxfRecord,
} from '../raw/inventory'
import { type DxfImportNote } from '../import/import-note'
import { type DxfTable } from '../tables/tables'
import { type DxfToken } from '../raw/tokenize'

const TABLES = new Set([
    'VPORT',
    'LTYPE',
    'LAYER',
    'STYLE',
    'VIEW',
    'UCS',
    'APPID',
    'DIMSTYLE',
    'BLOCK_RECORD',
])
const DBX = 'ObjectDBX Classes'
const CLASSES = new Map<string, readonly [string, string]>([
    ['ACDBDICTIONARYWDFLT', ['AcDbDictionaryWithDefault', DBX]],
    ['SUN', ['AcDbSun', 'SCENEOE']],
    ['VISUALSTYLE', ['AcDbVisualStyle', DBX]],
    ['MATERIAL', ['AcDbMaterial', DBX]],
    ['SCALE', ['AcDbScale', DBX]],
    ['TABLESTYLE', ['AcDbTableStyle', DBX]],
    ['MLEADERSTYLE', ['AcDbMLeaderStyle', 'ACDB_MLEADERSTYLE_CLASS']],
    ['DICTIONARYVAR', ['AcDbDictionaryVar', DBX]],
    ['CELLSTYLEMAP', ['AcDbCellStyleMap', DBX]],
    ['MENTALRAYRENDERSETTINGS', ['AcDbMentalRayRenderSettings', 'SCENEOE']],
    ['ACDBDETAILVIEWSTYLE', ['AcDbDetailViewStyle', DBX]],
    ['ACDBSECTIONVIEWSTYLE', ['AcDbSectionViewStyle', DBX]],
    ['RASTERVARIABLES', ['AcDbRasterVariables', 'ISM']],
    ['ACDBPLACEHOLDER', ['AcDbPlaceHolder', DBX]],
    ['LAYOUT', ['AcDbLayout', DBX]],
])
const FRAMING = [
    10, 11, 12, 13, 14, 15, 16, 17, 20, 21, 22, 23, 24, 25, 26, 27, 36, 37, 40,
    41, 42, 43, 44, 50, 51, 65, 71, 72, 73, 74, 75, 76, 77, 78, 79, 110, 111,
    112, 120, 121, 122, 130, 131, 132, 146, 281,
]
const DIMENSION_SETTINGS = [
    3, 4, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 71, 72, 73, 74, 75, 76, 77,
    78, 79, 140, 141, 142, 143, 144, 145, 146, 147, 148, 170, 171, 172, 173,
    174, 175, 176, 177, 178, 179, 271, 272, 273, 274, 275, 276, 277, 278, 279,
    280, 281, 282, 283, 284, 285, 286, 288, 289, 340, 371, 372,
]
const ROWS = new Map<string, readonly number[]>([
    ['VPORT', FRAMING],
    ['STYLE', [3, 4, 40, 41, 42, 50, 71]],
    ['DIMSTYLE', DIMENSION_SETTINGS],
    ['APPID', []],
    ['BLOCK_RECORD', [340]],
])

function outside(
    record: DxfRecord,
    codes: readonly number[],
): DxfToken | undefined {
    return record.tokens.find(({ code }) => !codes.includes(code))
}

function nameOf(record: DxfRecord, code: number): string | undefined {
    const groups = record.tokens.filter((group) => group.code === code)
    const value = groups[0]?.value

    return groups.length === 1 && typeof value === 'string' ? value : undefined
}

function note(record: DxfRecord, reason?: string): DxfImportNote {
    const name = record.type === 'TABLE' ? nameOf(record, 2) : record.type

    return {
        kind: reason === undefined ? 'metadata' : 'unsupported',
        message:
            reason ??
            `Standard ${name} metadata is rebuilt or omitted on export.`,
        recordType: record.type,
        line: record.line,
        ...handleOf(record),
    }
}

function rowName(record: DxfRecord): boolean {
    const name = nameOf(record, 2)?.toUpperCase()

    switch (record.type) {
        case 'VPORT':
            return name === '*ACTIVE'
        case 'STYLE':
        case 'DIMSTYLE':
            return name === 'STANDARD'
        case 'APPID':
            return Boolean(name?.trim())
        case 'BLOCK_RECORD':
            return name === '*MODEL_SPACE' || name === '*PAPER_SPACE'
        default:
            return false
    }
}

function tableRow(record: DxfRecord): DxfImportNote {
    const codes = ROWS.get(record.type)
    const flags = record.tokens.filter(({ code }) => code === 70)
    const ordinaryFlags = flags.every(
        ({ value }) => value === 0 || value === 64,
    )
    const identity = record.type === 'DIMSTYLE' ? 105 : 5
    const ordinary = codes !== undefined && rowName(record) && ordinaryFlags

    if (ordinary && !outside(record, [2, identity, 70, 100, 330, ...codes])) {
        return note(record)
    }

    return note(record, `Unqualified ${record.type} table entry.`)
}

function tableNotes(table: DxfTable): DxfImportNote[] {
    if (!TABLES.has(table.name)) {
        return [note(table, `Unsupported table ${table.name}.`)]
    }

    const headerCodes =
        table.name === 'DIMSTYLE'
            ? [2, 5, 70, 71, 100, 330]
            : [2, 5, 70, 100, 330]
    const extra = outside(table, headerCodes)
    const notes: DxfImportNote[] = []

    if (extra !== undefined) {
        notes.push({
            ...note(
                table,
                `Unsupported ${table.name} table header group ${extra.code}.`,
            ),
            line: extra.line,
            code: extra.code,
        })
    }

    if (table.name !== 'LAYER' && table.name !== 'LTYPE') {
        for (const entry of table.entries) {
            notes.push(tableRow(entry))
        }
    }

    return notes
}

function classNote(record: DxfRecord): DxfImportNote {
    const definition = CLASSES.get(nameOf(record, 1) ?? '')
    const known =
        record.type === 'CLASS' &&
        definition !== undefined &&
        nameOf(record, 2) === definition[0] &&
        nameOf(record, 3) === definition[1]

    return known && !outside(record, [1, 2, 3, 90, 91, 280, 281])
        ? note(record)
        : note(record, 'Unqualified class declaration.')
}

function blockMetadata(record: DxfRecord): DxfImportNote | undefined {
    if (record.type === 'BLOCK') {
        const extra = outside(record, [1, 2, 3, 5, 8, 10, 20, 30, 70, 100, 330])
        const file = record.tokens.find(
            ({ code, value }) => code === 1 && value !== '',
        )
        const token = extra ?? file

        if (token !== undefined) {
            return {
                ...note(record, `Unqualified BLOCK group ${token.code}.`),
                code: token.code,
                line: token.line,
            }
        }
    }

    if (record.type === 'ENDBLK' && outside(record, [5, 8, 100, 330])) {
        return note(record, 'Unqualified end-of-block metadata.')
    }

    return undefined
}

function tableLinkNotes(
    tables: readonly DxfTable[],
    accepted: ReadonlySet<DxfRecord>,
): DxfImportNote[] {
    const targets = new Map<string, DxfRecord>()
    const notes: DxfImportNote[] = []

    for (const record of accepted) {
        const key = handleKey(handleOf(record).handle)

        if (key !== undefined) {
            targets.set(key, record)
        }
    }

    const linked = tables.filter(
        ({ name }) => name === 'LAYER' || name === 'BLOCK_RECORD',
    )

    for (const { entries } of linked) {
        for (const record of entries) {
            const issue = tableReferenceIssue(record, targets)

            if (issue !== undefined) {
                notes.push(issue)
            }
        }
    }

    return notes
}

function tableReferenceIssue(
    record: DxfRecord,
    targets: ReadonlyMap<string, DxfRecord>,
): DxfImportNote | undefined {
    const code = record.type === 'LAYER' ? 390 : 340
    const groups = attributeGroups(record.tokens, [code]).get(code)!
    const token = groups.at(-1)

    if (token === undefined) {
        return undefined
    }

    const target = targets.get(handleKey(token.value) ?? '')

    if (groups.length === 1 && matchesTableLink(record, target)) {
        return undefined
    }

    return {
        ...note(
            record,
            `Unqualified ${record.type} reference in group ${code}.`,
        ),
        code,
        line: token.line,
    }
}

function matchesTableLink(
    record: DxfRecord,
    target: DxfRecord | undefined,
): boolean {
    if (record.type === 'LAYER') {
        return target?.type === 'ACDBPLACEHOLDER'
    }

    if (target?.type !== 'LAYOUT') {
        return false
    }

    const layout = target.tokens.findIndex(
        ({ code, value }) => code === 100 && value === 'AcDbLayout',
    )
    const block = target.tokens
        .slice(layout + 1)
        .find(({ code }) => code === 330)
    const key = handleKey(handleOf(record).handle)

    return key !== undefined && handleKey(block?.value) === key
}

function inspectSections(tokens: readonly DxfToken[]) {
    const notes: DxfImportNote[] = []
    const objects: DxfRecord[] = []

    for (const { section, record } of sectionRecords(tokens)) {
        if (section === 'OBJECTS') {
            objects.push(record)
        } else if (section === 'CLASSES') {
            notes.push(classNote(record))
        } else if (section === 'BLOCKS') {
            const issue = blockMetadata(record)

            if (issue) {
                notes.push(issue)
            }
        }
    }

    return { objects, notes }
}

export function qualifyAuxiliaryContent(
    tokens: readonly DxfToken[],
    tables: readonly DxfTable[],
): readonly DxfImportNote[] {
    const { objects, notes: sectionNotes } = inspectSections(tokens)
    const notes = tables.flatMap(tableNotes).concat(sectionNotes)
    const accepted = qualifiedObjects(objects, tables)

    for (const issue of tableLinkNotes(tables, accepted)) {
        notes.push(issue)
    }

    for (const record of objects) {
        const reason = accepted.has(record)
            ? undefined
            : `Unqualified ${record.type} object content or dependencies.`

        notes.push(note(record, reason))
    }

    return notes
}
