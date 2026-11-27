import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../document/document'
import { allocateId, createIdState, type IdState } from '../document/id'
import { createAciColor } from '../document/properties'
import { type Layer } from '../document/schema'
import { writeDxf, type DxfContent } from './dxf-writer'
import { readDxfHeader } from './header'
import { importDxfDrawing } from './import-drawing'
import { attributeGroups, records } from './inventory'
import { readDxfLayers } from './layers'
import { readDxfLinetypes } from './linetypes'
import { readDxfTables } from './tables'
import { tokenizeDxf, type DxfToken } from './tokenize'

const EMPTY_REFERENCE = '../../fixtures/dxf/writer/empty-r2000.dxf'
const LAYERS_REFERENCE = '../../fixtures/dxf/writer/layers-r2000.dxf'

/** Tokenizes writer output, failing the test on a malformed result. */
function tokensOf(text: string): readonly DxfToken[] {
    const result = tokenizeDxf(text)

    if (result.kind !== 'tokens') {
        throw new Error(`Line ${result.line}: ${result.message}`)
    }

    return result.tokens
}

/** The layers and current layer of a new empty document. */
function emptyContent(): DxfContent {
    const { document } = createEmptyDocument(createIdState('writer', 0), {
        modelTolerance: { distance: 1e-7 },
    })

    return {
        layers: document.layers,
        currentLayerId: document.defaults.layerId,
    }
}

/** Layers covering each written property, with a locked current layer. */
function layeredContent(): DxfContent {
    let state: IdState = createIdState('layers', 0)
    const layer = (name: string, changes: Partial<Layer> = {}): Layer => {
        const allocated = allocateId('layer', state)

        state = allocated.nextState

        return {
            id: allocated.id,
            name,
            color: createAciColor(7),
            visible: true,
            frozen: false,
            locked: false,
            lineweight: 'default',
            linetype: 'continuous',
            ...changes,
        }
    }
    const layers = [
        layer('0'),
        layer('Outline', {
            color: createAciColor(3),
            locked: true,
            lineweight: 35,
        }),
        layer('Hidden', {
            color: createAciColor(1),
            visible: false,
            lineweight: 0,
        }),
        layer('Frozen', {
            color: createAciColor(5),
            visible: false,
            frozen: true,
            lineweight: 211,
        }),
        layer('Plan 2', { color: createAciColor(255) }),
    ]

    return { layers, currentLayerId: layers[1]!.id }
}

/** Reads written layers back through the table, linetype and layer readers. */
function readLayers(text: string) {
    const tables = readDxfTables(tokensOf(text))

    if (tables.kind !== 'tables') {
        throw new Error(tables.message)
    }

    const table = (name: string) =>
        tables.tables.find((item) => item.name === name)!
    const linetypes = readDxfLinetypes(table('LTYPE'))

    return { linetypes, layers: readDxfLayers(table('LAYER'), linetypes) }
}

describe('DXF writer', () => {
    it('matches the reference files that the Python structure check verifies', async () => {
        const text = writeDxf(emptyContent())

        expect(writeDxf(emptyContent())).toBe(text)
        await expect(text).toMatchFileSnapshot(EMPTY_REFERENCE)
        await expect(writeDxf(layeredContent())).toMatchFileSnapshot(
            LAYERS_REFERENCE,
        )
    })

    it('writes the six sections and nine tables in order', () => {
        const all = Array.from(records(tokensOf(writeDxf(emptyContent()))))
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
        const tokens = tokensOf(writeDxf(layeredContent()))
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

    it('writes layers that the reader turns back into the same layers', () => {
        const content = layeredContent()
        const text = writeDxf(content)
        const { linetypes, layers } = readLayers(text)
        const header = readDxfHeader(tokensOf(text))

        expect(linetypes.map(({ value }) => value)).toEqual([
            'by-block',
            'by-layer',
            'continuous',
        ])
        expect(layers.map(({ value }) => value)).toEqual(
            // toEqual ignores the undefined ID, which the reader never assigns.
            content.layers.map((layer) => ({ ...layer, id: undefined })),
        )
        expect(
            layers.map(({ issues }) =>
                issues.map(({ kind, code }) => [kind, code]),
            ),
        ).toEqual([[], [], [], [['converted', 70]], []])
        expect(header).toMatchObject({
            kind: 'header',
            header: { currentLayer: 'Outline' },
        })
    })

    it('rejects layers that cannot form a valid drawing', () => {
        const content = layeredContent()
        const [zero, outline, hidden, frozen] = content.layers
        const cases: [DxfContent, string][] = [
            [{ ...content, layers: content.layers.slice(1) }, 'layer 0'],
            [
                {
                    ...content,
                    layers: [
                        ...content.layers,
                        { ...hidden!, name: 'OUTLINE' },
                    ],
                },
                'unique',
            ],
            [
                { ...content, layers: [zero!, { ...outline!, name: 'a<b' }] },
                'valid name',
            ],
            [
                { ...content, currentLayerId: emptyContent().currentLayerId },
                'one of the layers',
            ],
            [{ ...content, currentLayerId: frozen!.id }, 'cannot be frozen'],
        ]

        for (const [invalid, message] of cases) {
            expect(() => writeDxf(invalid), message).toThrow(message)
        }
    })

    it('reads back through the importer with only the units left for CAD-057', () => {
        const result = importDxfDrawing(writeDxf(layeredContent()), {
            fileName: 'layers.dxf',
            namespace: 'writer-54',
            modelTolerance: { distance: 1e-7 },
        })

        expect(result.entities).toEqual([])
        expect(
            result.notes.filter(({ kind }) => kind === 'unsupported'),
        ).toEqual([
            {
                kind: 'unsupported',
                code: 70,
                message: 'Missing $INSUNITS.',
            },
        ])
    })
})
