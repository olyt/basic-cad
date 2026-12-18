import { createEmptyDocument } from '../../document/model/document'
import { admitDocument } from '../../document/admission/document-admission'
import {
    allocateId,
    createIdState,
    type IdKind,
    type IdState,
} from '../../document/model/id'
import { readText } from '../../document/model/record'
import {
    type DrawingDocument,
    type Entity,
    type Layer,
} from '../../document/model/schema'
import {
    createModelTolerance,
    type ModelTolerance,
} from '../../geometry/math/tolerance'
import { type DxfImportNote } from './import-note'
import {
    foldName,
    importTableNotes,
    type DxfImportRecords,
} from './import-table-notes'

export interface DxfImportOptions {
    readonly fileName: string
    readonly namespace: string
    readonly modelTolerance: ModelTolerance
}

interface ImportedDocument {
    readonly notes: readonly DxfImportNote[]
    readonly document?: DrawingDocument
    readonly nextIdState?: IdState
}

function currentLayer(
    layers: readonly Omit<Layer, 'id'>[],
    requested?: string,
) {
    const unfrozen = layers.filter((layer) => !layer.frozen)
    const match =
        requested === undefined
            ? undefined
            : unfrozen.find(
                  ({ name }) => foldName(name) === foldName(requested),
              )

    return {
        current:
            match ?? unfrozen.find(({ name }) => name === '0') ?? unfrozen[0],
        fallback: match === undefined,
    }
}

function importSettings(data: DxfImportRecords) {
    const layers = data.layers.flatMap(({ value }) =>
        value === undefined ? [] : [value],
    )
    const zero = layers.find(({ name }) => name === '0')
    const { current, fallback } = currentLayer(layers, data.header.currentLayer)
    const notes = importTableNotes(data, current?.name)
    const { units, unitCode } = data.header

    if (!zero) {
        notes.push({
            kind: 'unsupported',
            message: 'No representable layer 0.',
        })
    }

    if (!current) {
        notes.push({
            kind: 'unsupported',
            message: 'No unfrozen layer is available for $CLAYER.',
        })
    }

    if (units === undefined) {
        notes.push({
            kind: 'unsupported',
            code: 70,
            message:
                unitCode === undefined
                    ? 'Missing $INSUNITS.'
                    : `Unsupported $INSUNITS code ${unitCode}.`,
        })
    }

    const usableLayers = zero !== undefined && current !== undefined

    if (!usableLayers || units === undefined) {
        return { notes }
    }

    if (fallback) {
        notes.push({
            kind: 'converted',
            code: 8,
            message: `Selected ${current.name} for missing, unresolved or frozen $CLAYER.`,
        })
    }

    return { notes, settings: { layers, current, units } }
}

export function assembleImportDocument(
    data: DxfImportRecords,
    options: DxfImportOptions,
): ImportedDocument {
    const { fileName, namespace, modelTolerance } = options
    const state = createIdState(namespace, 0)
    const tolerance = createModelTolerance(modelTolerance.distance)

    readText(fileName, 'Source filename')

    const { notes, settings } = importSettings(data)

    if (settings === undefined) {
        return { notes }
    }

    const { layers, current, units } = settings
    const empty = createEmptyDocument(state, {
        units,
        modelTolerance: tolerance,
    })
    let nextIdState = empty.nextIdState
    const nextId = <Kind extends IdKind>(kind: Kind) => {
        const allocated = allocateId(kind, nextIdState)

        nextIdState = allocated.nextState

        return allocated.id
    }
    const mapped = layers.map((layer) => ({
        ...layer,
        id:
            layer.name === '0'
                ? empty.document.defaults.layerId
                : nextId('layer'),
    }))
    const ids = new Map(mapped.map(({ name, id }) => [name, id]))
    const sourceId = nextId('source')
    const entities: Entity[] = []

    for (const item of data.entities) {
        if (!item.value) {
            continue
        }

        const { layerName, ...properties } = item.value
        const layerId = ids.get(layerName)

        if (layerId === undefined) {
            notes.push({
                kind: 'unsupported',
                line: item.record.line,
                message: `Unresolved entity layer ${layerName}.`,
            })
            continue
        }

        const source = {
            sourceId,
            ...(item.handle === undefined ? {} : { handle: item.handle }),
        }

        entities.push({ id: nextId('entity'), ...properties, source, layerId })
    }

    const document = admitDocument({
        ...empty.document,
        defaults: {
            ...empty.document.defaults,
            layerId: ids.get(current.name)!,
        },
        layers: mapped,
        entities,
        sources: [
            {
                id: sourceId,
                format: 'dxf',
                fileName,
                version: data.header.sourceVersion,
            },
        ],
    })

    return { notes, document, nextIdState }
}
