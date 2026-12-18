import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importDxfDrawing } from '../../src/dxf-io/import/import-drawing'
import { decodeText } from '../../src/file-io/text-codec'

const fixture = new URL(
    '../../fixtures/dxf/r2000/ezdxf/primitives-mm.dxf',
    import.meta.url,
)
const source = decodeText(readFileSync(fixture), 'windows-1252')
const options = {
    fileName: 'primitives-mm.dxf',
    namespace: 'auxiliary-report',
    modelTolerance: { distance: 1e-7 },
}

const mutations = [
    {
        label: 'a dangling plot style on layer 0',
        prefix: '\n  2\n0\n 70\n0\n 62\n7\n  6\nContinuous\n370\n-3\n390\n',
        before: '13\n',
        after: 'DEADBEEF\n',
        issue: { recordType: 'LAYER', handle: '27', code: 390 },
    },
    {
        label: 'a dictionary child claiming a different owner',
        prefix: '\n  0\nDICTIONARY\n  5\nB\n330\n',
        before: 'A\n',
        after: 'C\n',
        issue: { recordType: 'DICTIONARY', handle: 'B' },
    },
    {
        label: 'custom paper size on Layout1',
        prefix: '\n  0\nLAYOUT\n  5\n1E\n330\nD\n100\nAcDbPlotSettings\n  1\n\n  4\n',
        before: 'A3\n',
        after: 'A2\n',
        issue: { recordType: 'LAYOUT', handle: '1E' },
    },
    {
        label: 'application data on a numbered paper-space block',
        prefix: '\n  0\nSECTION\n  2\nBLOCKS\n',
        before: '  0\nBLOCK\n',
        after:
            '  0\nBLOCK\n  5\nABC\n  2\n*Paper_Space1\n' +
            '1001\nACAD\n1000\nuser payload\n  0\nENDBLK\n  0\nBLOCK\n',
        issue: { recordType: 'BLOCK', handle: 'ABC', code: 1001 },
    },
    {
        label: 'a custom object alongside ordinary objects',
        prefix: '\n  0\nSECTION\n  2\nOBJECTS\n',
        before: '  0\nDICTIONARY\n',
        after: '  0\nCUSTOM_ITEM\n  5\nABC\n330\nA\n  0\nDICTIONARY\n',
        issue: { recordType: 'CUSTOM_ITEM', handle: 'ABC' },
    },
    {
        label: 'an unfamiliar header variable',
        prefix: '  0\nSECTION\n  2\nHEADER\n',
        before: '  9\n$ACADVER\n',
        after: '  9\n$CUSTOM_VALUE\n 40\n25\n  9\n$ACADVER\n',
        issue: {
            recordType: 'HEADER',
            message: expect.stringContaining('$CUSTOM_VALUE'),
        },
    },
    {
        label: 'an explicit current lineweight outside the qualified defaults',
        prefix: '\n  9\n$CELWEIGHT\n370\n',
        before: '-1\n',
        after: '25\n',
        issue: {
            recordType: 'HEADER',
            message: expect.stringContaining('$CELWEIGHT'),
        },
    },
]

describe('DXF auxiliary admission', () => {
    it('admits the unmodified drawing', () => {
        expect(importDxfDrawing(source, options).decision).toBe('editable')
    })

    it.each(mutations)(
        'reports $label while preserving the model-space preview',
        (mutation) => {
            const { prefix, before, after, issue } = mutation
            const parts = source.split(prefix + before)

            expect(parts).toHaveLength(2)

            const result = importDxfDrawing(parts.join(prefix + after), options)

            expect(result.decision).toBe('read-only-preview')
            expect(result.entities.filter(({ value }) => value)).toHaveLength(3)
            expect(result.notes).toContainEqual(
                expect.objectContaining({ kind: 'unsupported', ...issue }),
            )
        },
    )
})
