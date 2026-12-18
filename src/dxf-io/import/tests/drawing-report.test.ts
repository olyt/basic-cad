import { describe, expect, it } from 'vitest'
import { readDxfDrawingReport } from '../drawing-report'
import { tokenizeDxf } from '../../raw/tokenize'

function section(name: string, body: string): string {
    return `0\nSECTION\n2\n${name}\n${body}0\nENDSEC\n`
}

function table(name: string, entries: string): string {
    return `0\nTABLE\n2\n${name}\n${entries}0\nENDTAB\n`
}

const model = '0\nBLOCK_RECORD\n5\n17\n2\n*Model_Space\n'
const paper = '0\nBLOCK_RECORD\n5\n1B\n2\n*Paper_Space\n'
const ltype = '0\nLTYPE\n2\nCONTINUOUS\n70\n0\n72\n65\n73\n0\n40\n0\n'
const layer = '0\nLAYER\n2\n0\n6\nCONTINUOUS\n62\n7\n70\n0\n370\n-3\n'
const tables = section(
    'TABLES',
    table('BLOCK_RECORD', model + paper) +
        table('LTYPE', ltype) +
        table('LAYER', layer),
)
const owner = '330\n17\n'
const lineBody = '8\n0\n10\n1\n20\n2\n11\n3\n21\n4\n'

function line(handle: string, attributes = ''): string {
    return `0\nLINE\n5\n${handle}\n${attributes}${lineBody}`
}

function read(text: string, distance = 1e-7) {
    const tokens = tokenizeDxf(`${text}0\nEOF\n`)

    if (tokens.kind !== 'tokens') {
        throw new Error(tokens.message)
    }

    return readDxfDrawingReport(tokens.tokens, { distance })
}

function report(text: string) {
    const result = read(text)

    if (result.kind !== 'report') {
        throw new Error(result.message)
    }

    return result
}

function entitiesOf(body: string, prefix = tables) {
    return report(prefix + section('ENTITIES', body)).entities
}

describe('DXF drawing report', () => {
    it('keeps eligible preview geometry and associates raw issues by source record', () => {
        const records = line('A1', owner) + line('A1', owner + '39\n2\n')
        const [clean, preview] = entitiesOf(records)

        expect(clean?.classification).toBe('supported')
        expect(preview?.classification).toBe('unsupported')
        expect(clean?.issues).toEqual([])
        expect(preview?.handle).toBe('A1')
        expect(preview?.value?.geometry).toEqual(clean?.value?.geometry)
        expect(preview?.value?.geometry.type).toBe('line')
        expect(preview?.issues.map(({ code, line }) => [code, line])).toEqual([
            [39, preview!.record.tokens.find(({ code }) => code === 39)!.line],
        ])
    })

    it('retains unknown ENTITIES records and excludes block geometry and OBJECTS', () => {
        const blocks = '0\nBLOCK\n2\nPart\n' + line('AA') + '0\nENDBLK\n'
        const content =
            section('BLOCKS', blocks) + section('OBJECTS', '0\nCUSTOM\n5\nCC\n')
        const text = '0\nTEXT\n5\nAB\n330\n17\n8\n0\n'
        const entities = entitiesOf(text, tables + content)

        expect(entities).toHaveLength(1)
        expect(entities[0]).toMatchObject({
            handle: 'AB',
            classification: 'unsupported',
            record: { type: 'TEXT' },
        })
        expect(entities[0]?.value).toBeUndefined()
    })

    it.each([
        '330\n1B\n',
        owner + '67\n1\n',
        owner + '410\nSheet\n',
        owner + '67\n1\n67\n0\n',
        owner + '410\nSheet\n410\nModel\n',
        '330\n1B\n' + owner,
        owner + owner,
        '330\nFF\n',
    ])(
        'withholds geometry with ambiguous model-space membership: %s',
        (attributes) => {
            const [entity] = entitiesOf(line('A1', attributes))

            expect(entity?.classification).toBe('unsupported')
            expect(entity?.value).toBeUndefined()
            expect(entity?.issues.length).toBeGreaterThan(0)
        },
    )

    it('withholds geometry when two block records claim its owner handle', () => {
        const ambiguous = tables.replace(model, model.repeat(2))
        const [entity] = entitiesOf(line('A1', owner), ambiguous)

        expect(entity?.classification).toBe('unsupported')
        expect(entity?.value).toBeUndefined()
        expect(entity?.issues.map(({ code }) => code)).toContain(330)
    })

    it.each([
        ['100\nAcDbEntity\n100\nCustomLine\n', 100],
        ['100\nAcDbEntity\n330\n1B\n', 330],
    ] as const)(
        'withholds geometry with unqualified subclass data %s',
        (fields, code) => {
            const result = report(
                tables + section('ENTITIES', line('A1', fields)),
            )
            const [entity] = result.entities

            expect(entity?.classification).toBe('unsupported')
            expect(entity?.value).toBeUndefined()
            expect(entity?.issues).toContainEqual(
                expect.objectContaining({ code }),
            )
        },
    )

    it('keeps a model-layout preview and reports no conversion for flipped paper-space geometry', () => {
        const modelLine = line('A1', owner + '410\nModel\n')
        const paperLine = line('A2', '330\n1B\n230\n-1\n')
        const [preview, paper] = entitiesOf(modelLine + paperLine)

        expect(preview?.value?.geometry.type).toBe('line')
        expect(preview?.issues.map(({ kind, code }) => [kind, code])).toEqual([
            ['unsupported', 410],
        ])
        expect(paper?.value).toBeUndefined()
        expect(paper?.issues.map(({ kind, code }) => [kind, code])).toEqual([
            ['unsupported', 330],
        ])
    })

    it('reports missing base owners without changing supported geometry', () => {
        const group = '102\n{REACTORS\n330\n17\n102\nREACTORS}\n'
        const objects =
            '0\nDICTIONARY\n5\nC\n330\n0\n0\nLAYOUT\n5\nD\n' +
            group +
            '100\nAcDbLayout\n330\n17\n'
        const drawing =
            tables +
            section('ENTITIES', line('A1') + line('A2', group)) +
            section('OBJECTS', objects)
        const { entities, missingOwners } = report(drawing)

        expect(entities[0]?.classification).toBe('supported')
        expect(entities[0]?.value?.geometry.type).toBe('line')
        expect(missingOwners).toMatchObject([
            { section: 'ENTITIES', record: { type: 'LINE' }, handle: 'A1' },
            { section: 'ENTITIES', record: { type: 'LINE' }, handle: 'A2' },
            { section: 'OBJECTS', record: { type: 'LAYOUT' }, handle: 'D' },
        ])
    })

    it('returns a line-numbered error for a malformed section and validates caller tolerance', () => {
        expect(read('0\nSECTION\n2\nENTITIES\n')).toMatchObject({
            kind: 'error',
            line: 5,
            message: expect.any(String),
        })
        expect(() => read('', -1)).toThrow(RangeError)
    })

    it.each(['ENTITIES', 'OBJECTS'])(
        'rejects duplicate %s sections',
        (name) => {
            expect(read(section(name, '').repeat(2))).toMatchObject({
                kind: 'error',
                line: 7,
            })
        },
    )
})
