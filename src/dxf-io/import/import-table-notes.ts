import { isLayerName } from '../../document/model/properties'
import { type DxfReportedEntity } from '../entities/entity-report'
import { type DxfHeader } from '../header/header'
import { type DxfImportNote } from './import-note'
import {
    attributeGroups,
    attributeTokens,
    handleOf,
    type DxfRecord,
} from '../raw/inventory'
import { type DxfLayer } from '../tables/layers'
import { LINETYPE_NAMES, type DxfLinetype } from '../tables/linetypes'
import { decodeUnicodeEscapes } from '../raw/unicode-escape'

export interface DxfImportRecords {
    readonly header: DxfHeader
    readonly layers: readonly DxfLayer[]
    readonly linetypes: readonly DxfLinetype[]
    readonly entities: readonly DxfReportedEntity[]
}

export function foldName(text: string): string {
    return text.toLowerCase().toUpperCase()
}

function usedNames(data: DxfImportRecords) {
    const layers = new Set<string>()
    const linetypes = new Set<string>()
    const collect = (record: DxfRecord) => {
        for (const token of attributeTokens(record.tokens)) {
            if (typeof token.value !== 'string') {
                continue
            }

            const target = token.code === 8 ? layers : linetypes

            if (token.code === 8 || token.code === 6) {
                target.add(foldName(decodeUnicodeEscapes(token.value)))
            }
        }
    }

    for (const { record } of data.layers) {
        collect(record)
    }

    for (const { record } of data.entities) {
        collect(record)
    }

    return { layers, linetypes }
}

function ordinaryPlotFlag(
    layer: DxfLayer,
    usedLayers: ReadonlySet<string>,
): boolean {
    if (
        layer.value?.name.toUpperCase() !== 'DEFPOINTS' ||
        usedLayers.has('DEFPOINTS')
    ) {
        return false
    }

    const groups = attributeGroups(layer.record.tokens, [290]).get(290)!

    return groups.length === 1 && groups[0]?.value === 0
}

// Simple dash definitions carry no references to shapes, text styles or application data.
const DASH_CODES = new Set([2, 3, 5, 40, 49, 70, 72, 73, 74, 100, 330])
const DASH_SUBCLASSES = new Set([
    'AcDbSymbolTableRecord',
    'AcDbLinetypeTableRecord',
])

function ordinaryLinetypeGroups(record: DxfRecord): boolean {
    const singleton = attributeGroups(record.tokens, [2, 3, 5, 330])

    if ([...singleton.values()].some((groups) => groups.length > 1)) {
        return false
    }

    return record.tokens.every(({ code, value }) =>
        code === 100
            ? DASH_SUBCLASSES.has(String(value))
            : DASH_CODES.has(code),
    )
}

function unusedPattern(item: DxfLinetype, used: ReadonlySet<string>): boolean {
    if (!isLayerName(item.name) || used.has(foldName(item.name))) {
        return false
    }

    if (
        LINETYPE_NAMES.has(item.name.toUpperCase()) ||
        item.reason === 'Duplicate linetype name.'
    ) {
        return false
    }

    if (!ordinaryLinetypeGroups(item.record)) {
        return false
    }

    const groups = attributeGroups(item.record.tokens, [40, 49, 70, 72, 73, 74])
    const single = (code: number) => {
        const values = groups.get(code)!

        return values.length === 1 ? values[0]!.value : undefined
    }
    const dashes = groups.get(49)!
    const modes = groups.get(74)!
    const flags = single(70)
    const length = single(40)
    const validLength = typeof length === 'number' && length > 0

    if (flags !== 0 && flags !== 64) {
        return false
    }

    if (single(72) !== 65 || !validLength) {
        return false
    }

    if (dashes.length === 0 || single(73) !== dashes.length) {
        return false
    }

    return (
        (modes.length === 0 || modes.length === dashes.length) &&
        modes.every(({ value }) => value === 0)
    )
}

function layerNotes(
    layer: DxfLayer,
    used: ReadonlySet<string>,
): DxfImportNote[] {
    const ordinary = ordinaryPlotFlag(layer, used)
    const source = { ...handleOf(layer.record), recordType: 'LAYER' }

    return layer.issues.map((issue) => ({
        ...source,
        ...issue,
        kind: ordinary && issue.code === 290 ? 'metadata' : issue.kind,
    }))
}

export function importTableNotes(
    data: DxfImportRecords,
    current?: string,
): DxfImportNote[] {
    const used = usedNames(data)

    for (const name of [current, data.header.currentLayer]) {
        if (name !== undefined) {
            used.layers.add(foldName(name))
        }
    }

    const notes = data.layers.flatMap((layer) => layerNotes(layer, used.layers))

    for (const item of data.linetypes) {
        if (item.reason !== undefined) {
            notes.push({
                kind: unusedPattern(item, used.linetypes)
                    ? 'metadata'
                    : 'unsupported',
                message: `Linetype ${item.name ?? '(unnamed)'}. ${item.reason}`,
                recordType: 'LTYPE',
                line: item.record.line,
                ...handleOf(item.record),
            })
        }
    }

    return notes
}
