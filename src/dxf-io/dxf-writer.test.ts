import { describe, expect, it } from 'vitest'
import { writeEmptyDxf } from './dxf-writer'
import { importDxfDrawing } from './import-drawing'
import { attributeGroups, records } from './inventory'
import { tokenizeDxf, type DxfToken } from './tokenize'

const REFERENCE = '../../fixtures/dxf/writer/empty-r2000.dxf'

/** Tokenizes writer output, failing the test on a malformed result. */
function tokensOf(text: string): readonly DxfToken[] {
    const result = tokenizeDxf(text)

    if (result.kind !== 'tokens') {
        throw new Error(`Line ${result.line}: ${result.message}`)
    }

    return result.tokens
}

describe('DXF writer: empty R2000 drawing', () => {
    it('matches the reference file that the Python structure check verifies', async () => {
        const text = writeEmptyDxf()

        expect(writeEmptyDxf()).toBe(text)
        await expect(text).toMatchFileSnapshot(REFERENCE)
    })

    it('writes the six sections and nine tables in order', () => {
        const all = Array.from(records(tokensOf(writeEmptyDxf())))
        const names = (type: string) =>
            all
                .filter((record) => record.type === type)
                .map((record) => record.tokens[0]?.value)

        expect(names('SECTION')).toEqual([
            'HEADER',
            'CLASSES',
            'TABLES',
            'BLOCKS',
            'ENTITIES',
            'OBJECTS',
        ])
        expect(names('TABLE')).toEqual([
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
        expect(all.at(-1)?.type).toBe('EOF')
    })

    it('numbers record handles from 1 and puts $HANDSEED right after them', () => {
        const tokens = tokensOf(writeEmptyDxf())
        const handles = Array.from(records(tokens))
            .filter(({ type }) => type !== 'SECTION')
            .flatMap(({ type, tokens: groups }) => {
                const code = type === 'DIMSTYLE' ? 105 : 5

                return attributeGroups(groups, [code]).get(code)!
            })
            .map(({ value }) => String(value))
        const seed =
            tokens[tokens.findIndex(({ value }) => value === '$HANDSEED') + 1]

        expect(handles).toEqual(
            handles.map((_, index) => (index + 1).toString(16).toUpperCase()),
        )
        expect(seed).toMatchObject({
            code: 5,
            value: (handles.length + 1).toString(16).toUpperCase(),
        })
    })

    it('reads back through the importer with only the units left for CAD-057', () => {
        const result = importDxfDrawing(writeEmptyDxf(), {
            fileName: 'empty.dxf',
            namespace: 'writer-53',
            modelTolerance: { distance: 1e-7 },
        })

        expect(result.entities).toEqual([])
        expect(result.notes.filter(({ kind }) => kind !== 'metadata')).toEqual([
            {
                kind: 'unsupported',
                code: 70,
                message: 'Missing $INSUNITS.',
            },
        ])
    })
})
