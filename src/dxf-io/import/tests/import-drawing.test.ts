import { describe, expect, it } from 'vitest'
import { importDxfDrawing } from '../import-drawing'

const options = {
    fileName: 'drawing.dxf',
    namespace: 'import-51',
    modelTolerance: { distance: 1e-7 },
}

function section(name: string, records: string) {
    return `0\nSECTION\n2\n${name}\n${records}0\nENDSEC\n`
}

function table(name: string, records: string) {
    return `0\nTABLE\n2\n${name}\n${records}0\nENDTAB\n`
}

const current = '9\n$CLAYER\n8\n0\n'
const header = section(
    'HEADER',
    '9\n$ACADVER\n1\nAC1015\n9\n$DWGCODEPAGE\n3\nANSI_1252\n9\n$INSUNITS\n70\n0\n' +
        current,
)
const tables = section(
    'TABLES',
    table('LTYPE', '0\nLTYPE\n2\nCONTINUOUS\n70\n0\n72\n65\n73\n0\n40\n0\n') +
        table(
            'LAYER',
            '0\nLAYER\n2\n0\n70\n0\n62\n7\n6\nCONTINUOUS\n370\n-3\n',
        ) +
        table('BLOCK_RECORD', '0\nBLOCK_RECORD\n5\n17\n2\n*Model_Space\n'),
)
const line = '0\nLINE\n5\nA1\n8\n0\n10\n1\n20\n2\n11\n3\n21\n4\n'

function drawing(entities = '', extra = '') {
    return header + tables + section('ENTITIES', entities) + extra + '0\nEOF\n'
}

describe('DXF import admission', () => {
    it('admits a clean empty unitless drawing', () => {
        const result = importDxfDrawing(drawing(), options)

        expect(result.decision).toBe('editable')
        expect(result.entities).toEqual([])
        expect(result.document).toMatchObject({
            units: 'unitless',
            entities: [],
        })
        expect(result.idState?.namespace).toBe(options.namespace)
    })

    it('reports an omitted owner and still admits the model-space LINE', () => {
        const result = importDxfDrawing(drawing(line), options)

        expect(result.decision).toBe('editable')
        expect(result.notes).toContainEqual(
            expect.objectContaining({
                kind: 'metadata',
                code: 330,
                handle: 'A1',
            }),
        )
        expect(result.document?.entities[0]?.source?.handle).toBe('A1')
    })

    it('reports the current-layer fallback on ordinary import', () => {
        const text = drawing().replace(current, '')
        const result = importDxfDrawing(text, options)

        expect(result.decision).toBe('editable')
        expect(result.notes).toContainEqual(
            expect.objectContaining({ kind: 'converted' }),
        )
        expect(result.document?.defaults.layerId).toBe(
            result.document?.layers[0]?.id,
        )
    })

    it('keeps unsupported attributes and paper-space drawing content out of editable admission', () => {
        const styled = line + '420\n16711935\n'
        const paper = line.replace('A1', 'A2') + '67\n1\n'
        const result = importDxfDrawing(drawing(styled + paper), options)

        expect(result.decision).toBe('read-only-preview')
        expect(result.idState).toBeUndefined()
        expect(
            result.entities.map(({ classification }) => classification),
        ).toEqual(['unsupported', 'unsupported'])
        expect(result.entities[0]?.value?.geometry.type).toBe('line')
        expect(result.entities[1]?.value).toBeUndefined()
        expect(result.entities[0]?.issues).toContainEqual(
            expect.objectContaining({ code: 420 }),
        )
        expect(result.entities[1]?.issues).toContainEqual(
            expect.objectContaining({ code: 67 }),
        )
    })

    it('includes an unsupported custom object in the file-wide decision', () => {
        const objects = section('OBJECTS', '0\nCUSTOM_OBJECT\n5\nAB\n330\n0\n')
        const result = importDxfDrawing(drawing(line, objects), options)

        expect(result.decision).toBe('read-only-preview')
        expect(result.notes).toContainEqual(
            expect.objectContaining({ kind: 'unsupported', handle: 'AB' }),
        )
        expect(result.entities[0]?.classification).toBe('supported')
    })

    it('withholds editing for an unqualified source version', () => {
        const result = importDxfDrawing(
            drawing(line).replace('AC1015', 'AC1027'),
            options,
        )

        expect(['reject', 'read-only-preview']).toContain(result.decision)
        expect(result.idState).toBeUndefined()
        expect(result.notes).toContainEqual(
            expect.objectContaining({ kind: 'unsupported' }),
        )
    })

    it('withholds editing when a damaged 0 group merges the first entity into its SECTION record', () => {
        const second = line.replace('A1', 'A2')
        const result = importDxfDrawing(
            drawing(line.replace('0\nLINE\n', '') + second),
            options,
        )

        expect(result.decision).toBe('read-only-preview')
        expect(result.entities.map(({ handle }) => handle)).toEqual(['A2'])
        expect(result.notes).toContainEqual(
            expect.objectContaining({
                kind: 'unsupported',
                recordType: 'SECTION',
                code: 5,
            }),
        )
    })

    it.each([
        drawing(line).replace('10\n1\n', '10\nbad\n'),
        drawing(line).replace('0\nENDSEC\n0\nEOF\n', '0\nEOF\n'),
        drawing(line).replace(current, current + current),
    ])('rejects a malformed source without a partial document', (text) => {
        const result = importDxfDrawing(text, options)

        expect(result.decision).toBe('reject')
        expect(result.document).toBeUndefined()
        expect(result.idState).toBeUndefined()
        expect(result.notes).toContainEqual(
            expect.objectContaining({
                kind: 'unsupported',
                line: expect.any(Number),
            }),
        )
    })
})
