import {
    createModelTolerance,
    type ModelTolerance,
} from '../../geometry/math/tolerance'
import { indexDxfReferences } from '../entities/entity-properties'
import {
    reportDxfEntity,
    type DxfReportedEntity,
} from '../entities/entity-report'
import {
    attributeGroups,
    handleKey,
    handleOf,
    ownerGroups,
    sectionRecords,
    type DxfRecord,
    type DxfInventory,
} from '../raw/inventory'
import { readDxfLayers, type DxfLayer } from '../tables/layers'
import { readDxfLinetypes, type DxfLinetype } from '../tables/linetypes'
import { readDxfStructure, type DxfTable } from '../tables/tables'
import { type DxfToken } from '../raw/tokenize'

type ReportSection = 'ENTITIES' | 'OBJECTS'

export interface MissingDxfOwner {
    readonly section: ReportSection
    readonly record: DxfRecord
    readonly handle?: string
}

export type DxfDrawingReport =
    | {
          readonly kind: 'report'
          readonly inventory: DxfInventory
          readonly tables: readonly DxfTable[]
          readonly layers: readonly DxfLayer[]
          readonly linetypes: readonly DxfLinetype[]
          readonly entities: readonly DxfReportedEntity[]
          readonly missingOwners: readonly MissingDxfOwner[]
      }
    | {
          readonly kind: 'error'
          readonly line: number
          readonly message: string
      }

// A model-space owner needs both a unique block record name and a unique handle.
function modelSpaceOwner(table: DxfTable | undefined): string | undefined {
    const blocks = (table?.entries ?? []).map(({ tokens }) => {
        const groups = attributeGroups(tokens, [2, 5])

        return {
            names: groups
                .get(2)!
                .map(({ value }) => String(value).toUpperCase()),
            handles: groups.get(5)!.map(({ value }) => handleKey(value)),
        }
    })
    const models = blocks.filter(({ names }) => names.includes('*MODEL_SPACE'))
    const model = models[0]

    if (models.length !== 1 || model === undefined) {
        return undefined
    }

    const key = model.handles[0]
    const unique = model.names.length === 1 && model.handles.length === 1

    const validKey = key !== undefined && key !== '0'

    if (!unique || !validKey) {
        return undefined
    }

    const claimants = blocks.filter(({ handles }) => handles.includes(key))

    return claimants.length === 1 ? key : undefined
}

function drawingReferences(tables: readonly DxfTable[]) {
    const table = (name: string) => tables.find((item) => item.name === name)
    const ltype = table('LTYPE')
    const layer = table('LAYER')
    const linetypes = ltype === undefined ? [] : readDxfLinetypes(ltype)
    const layers = layer === undefined ? [] : readDxfLayers(layer, linetypes)

    return {
        references: indexDxfReferences({ layers, linetypes }),
        layers,
        linetypes,
        modelSpaceOwner: modelSpaceOwner(table('BLOCK_RECORD')),
    }
}

function duplicateSection(inventory: DxfInventory) {
    const seen = new Set<string>()

    for (const { name, line } of inventory.sections) {
        if (seen.has(name)) {
            return {
                kind: 'error' as const,
                line,
                message: `Duplicate ${name} section.`,
            }
        }

        seen.add(name)
    }

    return undefined
}

export function readDxfDrawingReport(
    tokens: readonly DxfToken[],
    tolerance: ModelTolerance,
): DxfDrawingReport {
    const modelTolerance = createModelTolerance(tolerance.distance)
    const structure = readDxfStructure(tokens)

    if (structure.kind === 'error') {
        return structure
    }

    const { inventory, tables } = structure
    const duplicate = duplicateSection(inventory)

    if (duplicate !== undefined) {
        return duplicate
    }

    const context = { ...drawingReferences(tables), modelTolerance }
    const entities: DxfReportedEntity[] = []
    const missingOwners: MissingDxfOwner[] = []

    for (const { section, record } of sectionRecords(tokens)) {
        if (section !== 'ENTITIES' && section !== 'OBJECTS') {
            continue
        }

        if (ownerGroups(record).length === 0) {
            missingOwners.push({ section, record, ...handleOf(record) })
        }

        if (section === 'ENTITIES') {
            entities.push(reportDxfEntity(record, context))
        }
    }

    return {
        kind: 'report',
        entities,
        missingOwners,
        inventory,
        tables,
        layers: context.layers,
        linetypes: context.linetypes,
    }
}
