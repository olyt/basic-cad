import { describe, expect, it } from 'vitest'
import { allocateId } from '../../../document/model/id'
import { createAciColor } from '../../../document/model/properties'
import { createLine } from '../../../geometry/curves/curve'
import { type DxfReportedEntity } from '../../entities/entity-report'
import { assembleImportDocument } from '../import-document'
import { type DxfImportRecords } from '../import-table-notes'
import { type DxfRecord } from '../../raw/inventory'
import { type DxfLayer } from '../../tables/layers'
import { readDxfLinetypes } from '../../tables/linetypes'
import { type DxfToken } from '../../raw/tokenize'

function record(
    type: string,
    pairs: readonly (readonly [number, DxfToken['value']])[],
): DxfRecord {
    return {
        type,
        line: 1,
        tokens: pairs.map(([code, value], i) => ({
            code,
            value,
            line: 3 + 2 * i,
        })),
    }
}

function layer(name: string, frozen = false): DxfLayer {
    return {
        record: record('LAYER', [[2, name]]),
        name,
        issues: [],
        value: {
            name,
            visible: !frozen,
            frozen,
            locked: false,
            color: createAciColor(7),
            lineweight: 'default',
            linetype: 'continuous',
        },
    }
}

const options = {
    fileName: 'source.dxf',
    namespace: 'first',
    modelTolerance: { distance: 1e-7 },
}
const source: DxfImportRecords = {
    header: { units: 'inches', currentLayer: 'Plan', sourceVersion: 'AC1015' },
    layers: [layer('Plan'), layer('0')],
    linetypes: [],
    entities: [],
}

const line: DxfReportedEntity = {
    record: record('LINE', [[8, 'Plan']]),
    handle: 'AB',
    classification: 'supported',
    issues: [],
    value: {
        layerName: 'Plan',
        color: 'by-layer',
        linetype: 'by-layer',
        lineweight: 'by-layer',
        geometry: createLine({ x: 2, y: 10 }, { x: 3, y: 20 }),
    },
}

describe('DXF document assembly', () => {
    it('preserves layer and entity order, values and source provenance with fresh IDs', () => {
        const data = { ...source, entities: [line, { ...line, handle: 'AC' }] }
        const { document, nextIdState, notes } = assembleImportDocument(
            data,
            options,
        )
        const independent = assembleImportDocument(data, {
            ...options,
            namespace: 'second',
        })

        expect(notes).toEqual([])
        expect(document?.layers.map(({ name }) => name)).toEqual(['Plan', '0'])
        expect(document?.defaults.layerId).toBe(document?.layers[0]?.id)
        expect(document?.units).toBe('inches')
        expect(document?.entities.map(({ source }) => source?.handle)).toEqual([
            'AB',
            'AC',
        ])
        expect(document?.entities[0]).toMatchObject({
            layerId: document?.layers[0]?.id,
            geometry: line.value?.geometry,
            source: { sourceId: document?.sources[0]?.id },
        })
        expect(document?.sources[0]).toMatchObject({
            format: 'dxf',
            fileName: 'source.dxf',
            version: 'AC1015',
        })
        expect(independent.document?.id).not.toBe(document?.id)

        const next = allocateId('entity', nextIdState!).id

        expect(document?.entities.map(({ id }) => id)).not.toContain(next)
    })

    it('chooses the first unfrozen layer when layer 0 and the current layer are frozen', () => {
        const layers = [
            layer('Ice', true),
            layer('0', true),
            layer('Plan'),
            layer('Later'),
        ]
        const data = {
            ...source,
            header: { ...source.header, currentLayer: 'ice' },
            layers,
        }
        const { document, notes } = assembleImportDocument(data, options)

        expect(document?.defaults.layerId).toBe(document?.layers[2]?.id)
        expect(notes).toMatchObject([{ kind: 'converted', code: 8 }])
    })

    it.each([
        { ...source, layers: [layer('Plan')] },
        { ...source, layers: [layer('0', true)] },
        { ...source, header: {} },
        { ...source, header: { unitCode: 99 } },
    ])(
        'requires representable units, layer 0 and an unfrozen current layer',
        (data) => {
            const result = assembleImportDocument(data, options)

            expect(result.document).toBeUndefined()
            expect(result.nextIdState).toBeUndefined()
            expect(
                result.notes.some(({ kind }) => kind === 'unsupported'),
            ).toBe(true)
        },
    )

    it('allows only the unused Defpoints plot flag as layer metadata', () => {
        const raw = record('LAYER', [[290, 0]])
        const unplotted = {
            ...layer('Defpoints'),
            record: raw,
            issues: [
                {
                    kind: 'unsupported' as const,
                    code: 290,
                    line: 3,
                    message: 'Nonplotting layer.',
                },
            ],
        }
        const data = { ...source, layers: [...source.layers, unplotted] }
        const referenced = {
            ...line,
            record: record('LINE', [[8, 'deFPoints']]),
        }
        const notes = (input: DxfImportRecords) =>
            assembleImportDocument(input, options).notes

        expect(notes(data)).toMatchObject([
            { kind: 'metadata', code: 290, line: 3 },
        ])
        expect(notes({ ...data, entities: [referenced] })).toMatchObject([
            { kind: 'unsupported' },
        ])
        expect(
            notes({
                ...data,
                header: { ...data.header, currentLayer: 'DEFPOINTS' },
            }),
        ).toMatchObject([{ kind: 'unsupported' }])
    })

    it('keeps ordinary unused dash definitions apart from referenced and extended definitions', () => {
        const pairs = [
            [2, 'DASH'],
            [70, 0],
            [72, 65],
            [73, 2],
            [40, 4],
            [49, 3],
            [74, 0],
            [49, -1],
            [74, 0],
        ] as const
        const base = { ...record('TABLE', []), name: 'LTYPE' }
        const read = (
            extra: readonly (readonly [number, DxfToken['value']])[],
            entities: readonly DxfReportedEntity[],
        ) => {
            const entries = [record('LTYPE', [...pairs, ...extra])]
            const linetypes = readDxfLinetypes({ ...base, entries })

            return assembleImportDocument(
                { ...source, linetypes, entities },
                options,
            ).notes[0]?.kind
        }

        expect(read([], [])).toBe('metadata')
        expect(
            read([], [{ ...line, record: record('LINE', [[6, 'dash']]) }]),
        ).toBe('unsupported')
        expect(read([[9, 'extra']], [])).toBe('unsupported')
        expect(read([[100, 'CustomSubclass']], [])).toBe('unsupported')
    })
})
