import {
    LAYOUT,
    MATERIAL,
    MLEADER_STYLE,
    MLINE_STYLE,
    PLOT_SETTINGS,
    matchDefaults,
} from './auxiliary-defaults'
import {
    handleKey,
    handleOf,
    ownerGroups,
    type DxfRecord,
} from '../raw/inventory'
import { type DxfToken } from '../raw/tokenize'
import { type DxfTable } from '../tables/tables'

const ROOT = 'named objects dictionary'
const DICTIONARIES = new Set([
    'ACAD_COLOR',
    'ACAD_GROUP',
    'ACAD_LAYOUT',
    'ACAD_MATERIAL',
    'ACAD_MLEADERSTYLE',
    'ACAD_MLINESTYLE',
    'ACAD_PLOTSETTINGS',
    'ACAD_SCALELIST',
    'ACAD_TABLESTYLE',
    'ACAD_VISUALSTYLE',
    'EZDXF_META',
])
const ENTRIES = new Map<string, ReadonlyMap<string, string>>([
    [
        'ACAD_LAYOUT',
        new Map([
            ['Model', 'LAYOUT'],
            ['Layout1', 'LAYOUT'],
        ]),
    ],
    [
        'ACAD_MATERIAL',
        new Map([
            ['ByBlock', 'MATERIAL'],
            ['ByLayer', 'MATERIAL'],
            ['Global', 'MATERIAL'],
        ]),
    ],
    ['ACAD_MLEADERSTYLE', new Map([['Standard', 'MLEADERSTYLE']])],
    ['ACAD_MLINESTYLE', new Map([['Standard', 'MLINESTYLE']])],
    ['ACAD_PLOTSTYLENAME', new Map([['Normal', 'ACDBPLACEHOLDER']])],
    [
        'EZDXF_META',
        new Map([
            ['CREATED_BY_EZDXF', 'DICTIONARYVAR'],
            ['WRITTEN_BY_EZDXF', 'DICTIONARYVAR'],
        ]),
    ],
])

interface ObjectRole {
    readonly name: string
    readonly owner: string
    readonly parent: string
}

interface DictionaryEntry extends ObjectRole {
    readonly key: string
}

function childType(parent: string, name: string): string | undefined {
    if (parent !== ROOT) {
        return ENTRIES.get(parent)?.get(name)
    }

    if (name === 'ACAD_PLOTSTYLENAME') {
        return 'ACDBDICTIONARYWDFLT'
    }

    return DICTIONARIES.has(name) ? 'DICTIONARY' : undefined
}

function entriesOf(
    record: DxfRecord,
    role: ObjectRole,
): DictionaryEntry[] | undefined {
    const entries: DictionaryEntry[] = []
    const names = new Set<string>()
    const owner = handleKey(handleOf(record).handle)!

    for (let index = 0; index < record.tokens.length; index++) {
        const token = record.tokens[index]!

        if (token.code === 350 || token.code === 360) {
            return undefined
        }

        if (token.code !== 3) {
            continue
        }

        const name = String(token.value)
        const target = record.tokens[++index]
        const key = handleKey(target?.value)

        const invalid = target?.code !== 350 || names.has(name)

        if (invalid || key === undefined) {
            return undefined
        }

        names.add(name)
        entries.push({
            key,
            name,
            parent: role.name,
            owner,
        })
    }

    return entries
}

function objectIndex(objects: readonly DxfRecord[]) {
    const index = new Map<string, DxfRecord | undefined>()

    for (const record of objects) {
        const key = handleKey(handleOf(record).handle)

        if (key !== undefined && key !== '0') {
            index.set(key, index.has(key) ? undefined : record)
        }
    }

    return index
}

function registerChildren(
    record: DxfRecord,
    state: {
        role: ObjectRole
        index: ReturnType<typeof objectIndex>
        roles: Map<DxfRecord, ObjectRole>
    },
): boolean {
    const { role, index, roles } = state
    const entries = entriesOf(record, role)

    if (entries === undefined) {
        return false
    }

    for (const entry of entries) {
        const target = index.get(entry.key)

        if (
            target === undefined ||
            target.type !== childType(role.name, entry.name)
        ) {
            return false
        }

        if (roles.has(target)) {
            return false
        }

        roles.set(target, entry)
    }

    return true
}

function rootCandidates(objects: readonly DxfRecord[]) {
    const children = new Set<string | undefined>()

    for (const record of objects) {
        for (const token of record.tokens) {
            if (token.code === 350 || token.code === 360) {
                children.add(handleKey(token.value))
            }
        }
    }

    return objects.filter((record) => {
        if (
            record.type !== 'DICTIONARY' ||
            children.has(handleKey(handleOf(record).handle))
        ) {
            return false
        }

        const owners = ownerGroups(record)

        return owners.length === 0 || handleKey(owners[0]?.value) === '0'
    })
}

function tableReferences(tables: readonly DxfTable[]) {
    const links = new Map<string, string | undefined>()

    const addReference = (record: DxfRecord) => {
        const key = handleKey(handleOf(record).handle)
        const name = field(record.tokens, 2)

        if (key !== undefined && typeof name === 'string') {
            const link = record.type + '/' + name.toUpperCase()

            links.set(key, links.has(key) ? undefined : link)
        }
    }

    for (const table of tables) {
        if (table.name === 'STYLE' || table.name === 'BLOCK_RECORD') {
            table.entries.forEach(addReference)
        }
    }

    return links
}

// Separate base identity/reactors from subclass fields; an embedded extension is never an owner.
function subclasses(record: DxfRecord): Map<string, DxfToken[]> | undefined {
    const result = new Map<string, DxfToken[]>()
    let current = ''

    result.set(current, [])

    for (const token of record.tokens) {
        if (token.code === 100) {
            current = String(token.value)

            if (result.has(current)) {
                return undefined
            }

            result.set(current, [])
        } else {
            result.get(current)!.push(token)
        }
    }

    return result
}

function baseOnly(tokens: readonly DxfToken[], expectedOwner: string): boolean {
    const first = tokens.findIndex(({ code }) => code === 102)
    const base = [...tokens]

    if (first >= 0) {
        const [open, reactor, end] = base.splice(first, 3)
        const validEnd =
            end?.code === 102 &&
            (end.value === '}' || end.value === 'ACAD_REACTORS}')
        const validReactor =
            reactor?.code === 330 && handleKey(reactor.value) === expectedOwner

        const isOwnerReactor =
            open?.value === '{ACAD_REACTORS' && validEnd && validReactor

        if (!isOwnerReactor) {
            return false
        }
    }

    const owners = base.filter(({ code }) => code === 330)
    const validOwner =
        owners.length === 0 || handleKey(field(owners, 330)) === expectedOwner

    return validOwner && base.every(({ code }) => code === 5 || code === 330)
}

function field(tokens: readonly DxfToken[], code: number) {
    const matches = tokens.filter((token) => token.code === code)

    return matches.length === 1 ? matches[0]!.value : undefined
}

function ownedSubclasses(record: DxfRecord, role: ObjectRole) {
    const parts = subclasses(record)

    return parts && baseOnly(parts.get('')!, role.owner) ? parts : undefined
}

interface ObjectContext {
    readonly role: ObjectRole
    readonly references: ReturnType<typeof tableReferences>
    readonly subclasses: ReadonlyMap<string, DxfToken[]>
}

function layoutPayload(context: ObjectContext): boolean {
    const { role, references, subclasses } = context
    const plot = subclasses.get('AcDbPlotSettings')
    const layout = subclasses.get('AcDbLayout')

    const invalid = plot === undefined || layout === undefined

    if (invalid || subclasses.size !== 3) {
        return false
    }

    const model = role.name === 'Model'
    const block = handleKey(field(layout, 330))

    if (
        block === undefined ||
        references.get(block) !==
            (model ? 'BLOCK_RECORD/*MODEL_SPACE' : 'BLOCK_RECORD/*PAPER_SPACE')
    ) {
        return false
    }

    const layoutDefaults = [
        ...LAYOUT,
        [role.name, 1],
        [model ? 0 : 1, 71],
    ] as const

    return (
        matchDefaults(plot, [...PLOT_SETTINGS, [model ? 1024 : 0, 70]]) &&
        field(layout, 1) === role.name &&
        matchDefaults(
            layout.filter(({ code }) => code !== 330),
            layoutDefaults,
        )
    )
}

function namedStylePayload(type: string, context: ObjectContext): boolean {
    const { role, references, subclasses } = context
    const style = subclasses.get('AcDbMLeaderStyle')

    if (type === 'MLEADERSTYLE' && style !== undefined) {
        const textStyle = handleKey(field(style, 342))

        if (
            textStyle === undefined ||
            references.get(textStyle) !== 'STYLE/STANDARD'
        ) {
            return false
        }

        return (
            field(style, 3) === role.name &&
            matchDefaults(
                style.filter(({ code }) => code !== 342),
                [...MLEADER_STYLE, [role.name, 3]],
            )
        )
    }

    const material = type === 'MATERIAL'
    const tokens = subclasses.get(material ? 'AcDbMaterial' : 'AcDbMlineStyle')
    const nameCode = material ? 1 : 2

    return (
        tokens !== undefined &&
        field(tokens, nameCode) === role.name &&
        matchDefaults(tokens, [
            ...(material ? MATERIAL : MLINE_STYLE),
            [role.name, nameCode],
        ])
    )
}

function objectPayload(record: DxfRecord, context: ObjectContext): boolean {
    const { subclasses, role } = context

    if (isDictionary(record)) {
        return dictionaryPayload(record, context)
    }

    switch (record.type) {
        case 'ACDBPLACEHOLDER':
            return subclasses.size === 1
        case 'LAYOUT':
            return layoutPayload(context)
        case 'DICTIONARYVAR':
            return producerStamp(subclasses)
        default:
            return (
                role.parent !== ROOT &&
                subclasses.size === 2 &&
                namedStylePayload(record.type, context)
            )
    }
}

function producerStamp(parts: ObjectContext['subclasses']): boolean {
    const vars = parts.get('DictionaryVariables') ?? []
    const stamp = field(vars, 1)

    return (
        parts.size === 2 &&
        typeof stamp === 'string' &&
        /^[\w.+-]+ @ [\d:.T+Z-]+$/.test(stamp) &&
        matchDefaults(vars, [
            [stamp, 1],
            [0, 280],
        ])
    )
}

function isDictionary(record: DxfRecord): boolean {
    return record.type === 'DICTIONARY' || record.type === 'ACDBDICTIONARYWDFLT'
}

function dictionaryPayload(
    record: DxfRecord,
    { role, subclasses }: ObjectContext,
): boolean {
    const fields = subclasses.get('AcDbDictionary')

    if (fields === undefined) {
        return false
    }

    const metadata = fields.filter(({ code }) => code !== 3 && code !== 350)

    if (
        !matchDefaults(metadata, [
            [role.name === 'EZDXF_META' ? 1 : 0, 280],
            [1, 281],
        ])
    ) {
        return false
    }

    if (record.type === 'DICTIONARY') {
        return subclasses.size === 2
    }

    const defaults = subclasses.get('AcDbDictionaryWithDefault') ?? []
    const target = handleKey(field(defaults, 340))

    return (
        subclasses.size === 3 &&
        defaults.length === 1 &&
        target !== undefined &&
        target === handleKey(field(fields, 350))
    )
}

export function qualifiedObjects(
    objects: readonly DxfRecord[],
    tables: readonly DxfTable[],
): ReadonlySet<DxfRecord> {
    const roots = rootCandidates(objects)
    const roles = new Map<DxfRecord, ObjectRole>()
    const index = objectIndex(objects)
    const accepted = new Set<DxfRecord>()
    const references = tableReferences(tables)

    if (roots.length === 1) {
        roles.set(roots[0]!, { name: ROOT, parent: '', owner: '0' })
    }

    // Map iteration reaches children registered from an earlier dictionary irrespective of file order.
    for (const [record, role] of roles) {
        const parts = ownedSubclasses(record, role)
        const own = handleKey(handleOf(record).handle)

        const unique = own !== undefined && index.get(own) === record

        if (parts === undefined || !unique) {
            continue
        }

        if (
            isDictionary(record) &&
            !registerChildren(record, { role, index, roles })
        ) {
            continue
        }

        if (objectPayload(record, { role, subclasses: parts, references })) {
            accepted.add(record)
        }
    }

    return accepted
}
