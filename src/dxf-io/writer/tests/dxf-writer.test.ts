import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../../document/model/document'
import {
    allocateId,
    createIdState,
    type IdState,
} from '../../../document/model/id'
import { createAciColor } from '../../../document/model/properties'
import { type Entity, type Layer } from '../../../document/model/schema'
import { DRAWING_UNITS } from '../../../document/model/units'
import {
    createArc,
    createCircle,
    createLine,
    type Arc,
} from '../../../geometry/curves/curve'
import { createPolyline } from '../../../geometry/curves/polyline'
import { segmentEndpoints } from '../../../geometry/curves/segment'
import { curveDistance } from '../../../test-support/curve-distance'
import { seededRandom } from '../../../test-support/random'
import { writeDxf, type DxfContent } from '../dxf-writer'
import { type DxfExportOptions } from '../entity-writer'
import { readDxfHeader } from '../../header/header'
import { importDxfDrawing } from '../../import/import-drawing'
import { attributeGroups, records } from '../../raw/inventory'
import { readDxfLayers } from '../../tables/layers'
import { readDxfLinetypes } from '../../tables/linetypes'
import { readDxfTables } from '../../tables/tables'
import { tokenizeDxf, type DxfToken } from '../../raw/tokenize'

const EMPTY_REFERENCE = '../../../../fixtures/dxf/writer/empty-r2000.dxf'
const LAYERS_REFERENCE = '../../../../fixtures/dxf/writer/layers-r2000.dxf'
const PRIMITIVES_REFERENCE =
    '../../../../fixtures/dxf/writer/primitives-r2000.dxf'
const POLYLINES_REFERENCE =
    '../../../../fixtures/dxf/writer/polylines-r2000.dxf'
const UNICODE_REFERENCE = '../../../../fixtures/dxf/writer/unicode-r2000.dxf'
const IMPERIAL = ['inches', 'feet', 'miles', 'microinches', 'mils', 'yards']
const tolerance = { distance: 1e-7 }
const DEGREE = Math.PI / 180
const importOptions = {
    fileName: 'written.dxf',
    namespace: 'writer',
    modelTolerance: { distance: 1e-7 },
}

/** The written text, failing the test if the writer rejected anything. */
function written(content: DxfContent, options?: DxfExportOptions): string {
    const result = writeDxf(content, options)

    if (result.kind !== 'written') {
        throw new Error(JSON.stringify(result.rejections))
    }

    return result.text
}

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
        units: document.units,
        modelTolerance: document.modelTolerance,
        layers: document.layers,
        currentLayerId: document.defaults.layerId,
        entities: [],
    }
}

/** Builds layers with fresh IDs and default properties unless changed. */
function layerFactory(namespace: string) {
    let state: IdState = createIdState(namespace, 0)

    return (name: string, changes: Partial<Layer> = {}): Layer => {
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
}

/** Layers covering each written property, with a locked current layer. */
function layeredContent(): DxfContent {
    const layer = layerFactory('layers')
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

    return {
        units: 'millimeters',
        modelTolerance: tolerance,
        layers,
        currentLayerId: layers[1]!.id,
        entities: [],
    }
}

/** Cyrillic, Chinese, CP1252 and emoji layer names in an inch drawing, with the emoji layer current. */
function unicodeContent(): DxfContent {
    const layer = layerFactory('unicode')
    const layers = [
        layer('0'),
        layer('План'),
        layer('墙', { color: createAciColor(3) }),
        layer('Café'),
        layer('Emoji 😀', { color: createAciColor(6) }),
    ]
    const base: DxfContent = {
        units: 'inches',
        modelTolerance: tolerance,
        layers,
        currentLayerId: layers[4]!.id,
        entities: [],
    }

    return withEntities(
        [
            [
                createLine({ x: 0, y: 0 }, { x: 1, y: 1 }),
                { layerId: layers[1]!.id },
            ],
            [createCircle({ x: 2, y: 2 }, 1), { layerId: layers[4]!.id }],
        ],
        base,
    )
}

/** Model-space entities on the layered drawing, from a list of geometries and property changes. */
function withEntities(
    items: readonly (readonly [Entity['geometry'], Partial<Entity>?])[],
    content: DxfContent = layeredContent(),
): DxfContent {
    let state: IdState = createIdState('entities', 0)
    const entities = items.map(([geometry, changes]): Entity => {
        const allocated = allocateId('entity', state)

        state = allocated.nextState

        return {
            id: allocated.id,
            layerId: content.layers[0]!.id,
            color: 'by-layer',
            lineweight: 'by-layer',
            linetype: 'by-layer',
            geometry,
            ...changes,
        }
    })

    return { ...content, entities }
}

/** One of each entity, with counterclockwise, clockwise and wraparound arcs. */
function primitivesContent(): DxfContent {
    const outline = layeredContent().layers[1]!.id

    return withEntities([
        [
            createLine({ x: 1, y: 2 }, { x: 11, y: 2 }),
            {
                layerId: outline,
                color: createAciColor(2),
                lineweight: 25,
                linetype: 'continuous',
            },
        ],
        [createCircle({ x: 20, y: 5 }, 3), { lineweight: 'by-block' }],
        [
            createArc({
                center: { x: 30, y: 5 },
                radius: 4,
                startAngle: 350 * DEGREE,
                sweep: 20 * DEGREE,
            }),
            { linetype: 'by-block', lineweight: 'default' },
        ],
        [
            createArc({
                center: { x: 0, y: 0 },
                radius: 2,
                startAngle: 120 * DEGREE,
                sweep: -90 * DEGREE,
            }),
        ],
        [
            createArc({
                center: { x: -5, y: 1 },
                radius: 0.5,
                startAngle: 10 * DEGREE,
                sweep: -30 * DEGREE,
            }),
            { color: createAciColor(255) },
        ],
    ])
}

/** An open polyline with a clockwise semicircle, and a closed one whose closing segment is an arc. */
function polylinesContent(): DxfContent {
    const outline = layeredContent().layers[1]!.id
    const open = createPolyline(
        {
            closed: false,
            segments: [
                createArc({
                    center: { x: 5, y: 0 },
                    radius: 5,
                    startAngle: Math.PI,
                    sweep: -Math.PI,
                }),
                createLine({ x: 10, y: 0 }, { x: 10, y: 10 }),
            ],
        },
        tolerance,
    )
    const closed = createPolyline(
        {
            closed: true,
            segments: [
                createLine({ x: 0, y: 0 }, { x: 10, y: 0 }),
                createArc({
                    center: { x: 10, y: 5 },
                    radius: 5,
                    startAngle: 1.5 * Math.PI,
                    sweep: Math.PI,
                }),
                createLine({ x: 10, y: 10 }, { x: 0, y: 10 }),
                createArc({
                    center: { x: 0, y: 5 },
                    radius: 5,
                    startAngle: Math.PI / 2,
                    sweep: Math.PI,
                }),
            ],
        },
        tolerance,
    )

    return withEntities([
        [open, { lineweight: 50 }],
        [
            closed,
            {
                layerId: outline,
                color: createAciColor(4),
                lineweight: 'by-block',
            },
        ],
    ])
}

/** A polyline whose middle arc segment has the given sweep, joined to lines at both ends. */
function polylineAround(sweep: number): DxfContent {
    const arc = createArc({
        center: { x: 0, y: 0 },
        radius: 1,
        startAngle: 5,
        sweep,
    })
    const { start, end } = segmentEndpoints(arc)
    const polyline = createPolyline(
        {
            closed: false,
            segments: [
                createLine({ x: -3, y: -3 }, start),
                arc,
                createLine(end, { x: 3, y: 3 }),
            ],
        },
        tolerance,
    )

    return withEntities([[polyline, { color: createAciColor(6) }]])
}

/** The same arc traversed counterclockwise, as DXF stores it. */
function counterclockwise(arc: Arc): Arc {
    return arc.sweep > 0
        ? arc
        : createArc({
              ...arc,
              startAngle: arc.startAngle + arc.sweep,
              sweep: -arc.sweep,
          })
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
        const text = written(emptyContent())

        expect(written(emptyContent())).toBe(text)
        await expect(text).toMatchFileSnapshot(EMPTY_REFERENCE)
        await expect(written(layeredContent())).toMatchFileSnapshot(
            LAYERS_REFERENCE,
        )
        await expect(written(primitivesContent())).toMatchFileSnapshot(
            PRIMITIVES_REFERENCE,
        )
        await expect(written(polylinesContent())).toMatchFileSnapshot(
            POLYLINES_REFERENCE,
        )
        await expect(written(unicodeContent())).toMatchFileSnapshot(
            UNICODE_REFERENCE,
        )
    })

    it('writes the six sections and nine tables in order', () => {
        const all = Array.from(records(tokensOf(written(emptyContent()))))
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
        const tokens = tokensOf(written(primitivesContent()))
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
        const text = written(content)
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

    it('writes entities that the importer reads back, arcs counterclockwise', () => {
        const content = primitivesContent()
        const result = importDxfDrawing(written(content), importOptions)
        const names = new Map(content.layers.map(({ id, name }) => [id, name]))

        expect(
            result.entities.map(({ classification }) => classification),
        ).toEqual(content.entities.map(() => 'supported'))

        for (const [index, entity] of content.entities.entries()) {
            const { geometry, ...properties } = result.entities[index]!.value!
            const expected =
                entity.geometry.type === 'arc'
                    ? counterclockwise(entity.geometry)
                    : entity.geometry

            expect(properties).toEqual({
                layerName: names.get(entity.layerId),
                color: entity.color,
                lineweight: entity.lineweight,
                linetype: entity.linetype,
            })
            expect(geometry.type).toBe(expected.type)

            if (geometry.type === 'arc' && expected.type === 'arc') {
                expect(geometry.startAngle).toBeCloseTo(expected.startAngle, 12)
                expect(geometry.sweep).toBeCloseTo(expected.sweep, 12)
                expect(geometry).toMatchObject({
                    center: expected.center,
                    radius: expected.radius,
                })
            } else {
                expect(geometry).toEqual(expected)
            }
        }
    })

    it('keeps random arcs on their endpoints after writing and reading', () => {
        const random = seededRandom(55)
        const arcs = Array.from({ length: 2_000 }, () =>
            createArc({
                center: {
                    x: random.sign() * random.magnitude(-3, 6),
                    y: random.sign() * random.magnitude(-3, 6),
                },
                radius: random.magnitude(-3, 6),
                startAngle: random.between(0, 2 * Math.PI),
                sweep: random.sign() * random.between(1e-6, 2 * Math.PI - 1e-6),
            }),
        )
        const result = importDxfDrawing(
            written(withEntities(arcs.map((arc) => [arc]))),
            importOptions,
        )

        for (const [index, arc] of arcs.entries()) {
            const read = segmentEndpoints(
                result.entities[index]!.value!.geometry as Arc,
            )
            const ends = segmentEndpoints(arc)
            const [start, end] =
                arc.sweep > 0 ? [ends.start, ends.end] : [ends.end, ends.start]
            const allowed =
                arc.radius * 1e-12 +
                (Math.abs(arc.center.x) + Math.abs(arc.center.y)) * 1e-15

            expect(
                Math.hypot(read.start.x - start.x, read.start.y - start.y),
            ).toBeLessThanOrEqual(allowed)
            expect(
                Math.hypot(read.end.x - end.x, read.end.y - end.y),
            ).toBeLessThanOrEqual(allowed)
        }
    })

    it.each([1, -1])('preserves a nearly full arc in direction %i', (sign) => {
        const arc = createArc({
            center: { x: 0, y: 0 },
            radius: 10,
            startAngle: 1.718,
            sweep: sign * (2 * Math.PI - 2 ** -50),
        })
        const result = importDxfDrawing(
            written(withEntities([[arc]])),
            importOptions,
        )
        const restored = result.entities[0]?.value?.geometry

        expect(result.decision).toBe('editable')
        expect(restored).toMatchObject({
            type: 'arc',
            center: arc.center,
            radius: arc.radius,
        })
        expect((restored as Arc).sweep).toBeCloseTo(Math.abs(arc.sweep), 14)
        expect(curveDistance(restored!, arc)).toBeLessThanOrEqual(
            tolerance.distance,
        )
    })

    it('honors the drawing tolerance when rounding the angles of a large-radius arc', () => {
        const arc = createArc({
            center: { x: 0, y: 0 },
            radius: 1e12,
            startAngle: 1.718,
            sweep: 1.1,
        })
        const content = withEntities([[arc]])
        const looser = { distance: 0.001 }

        expect(writeDxf(content)).toMatchObject({
            kind: 'rejected',
            rejections: [{ entityId: content.entities[0]!.id }],
        })

        const text = written({ ...content, modelTolerance: looser })
        const restored = importDxfDrawing(text, {
            ...importOptions,
            modelTolerance: looser,
        })

        expect(restored.decision).toBe('editable')
        expect(
            curveDistance(restored.entities[0]!.value!.geometry, arc),
        ).toBeLessThanOrEqual(looser.distance)
    })

    it('writes a very short arc wherever it starts', () => {
        const arcs = [5, 300].map((degrees) =>
            createArc({
                center: { x: 0, y: 0 },
                radius: 1e4,
                startAngle: degrees * DEGREE,
                sweep: 1e-9,
            }),
        )
        const restored = importDxfDrawing(
            written(withEntities(arcs.map((arc) => [arc]))),
            importOptions,
        )

        for (const [index, arc] of arcs.entries()) {
            expect(
                curveDistance(restored.entities[index]!.value!.geometry, arc),
            ).toBeLessThanOrEqual(tolerance.distance)
        }
    })

    it('rejects an arc that degrees would turn into a zero turn, naming it', () => {
        const content = withEntities([
            [
                createArc({
                    center: { x: 0, y: 0 },
                    radius: 1,
                    startAngle: 5,
                    sweep: 1e-17,
                }),
            ],
        ])

        expect(writeDxf(content)).toEqual({
            kind: 'rejected',
            rejections: [
                {
                    entityId: content.entities[0]!.id,
                    message:
                        'ARC angles cannot preserve the geometry within model tolerance.',
                },
            ],
        })
    })

    it('writes polylines with bulges and closed flags that the importer reads back', () => {
        const content = polylinesContent()
        const result = importDxfDrawing(written(content), importOptions)

        for (const [index, entity] of content.entities.entries()) {
            const read = result.entities[index]!

            expect(read.classification).toBe('supported')
            expect(read.value).toMatchObject({
                color: entity.color,
                lineweight: entity.lineweight,
            })
            expect(
                curveDistance(read.value!.geometry, entity.geometry),
            ).toBeLessThanOrEqual(1e-12)
        }
    })

    it.each([false, true])(
        'reports the segment a shared vertex would collapse (closed=%s)',
        (closed) => {
            const origin = { x: 0, y: 0 }
            const far = { x: 1, y: 0 }
            const short = createLine(origin, { x: 5e-8, y: 0 })
            const long = createLine(origin, far)
            const segments = closed
                ? [long, createLine(far, origin), short]
                : [short, long]
            const polyline = createPolyline({ segments, closed }, tolerance)
            const content = withEntities([[polyline]])
            const entityId = content.entities[0]!.id

            expect(writeDxf(content)).toMatchObject({
                kind: 'rejected',
                rejections: [{ entityId, segment: closed ? 2 : 0 }],
            })

            const result = writeDxf(content, { decomposePolylines: true })

            expect(result).toMatchObject({
                kind: 'written',
                conversions: [{ entityId, entities: segments.length }],
            })

            const read = importDxfDrawing(
                result.kind === 'written' ? result.text : '',
                importOptions,
            )

            expect(read.decision).toBe('editable')
            expect(read.entities.map((e) => e.value?.geometry)).toEqual(
                segments,
            )
        },
    )

    it.each([1, -1])(
        'detects an amplified arc-center shift at a polyline joint (direction %i)',
        (sign) => {
            const arc = createArc({
                center: { x: 0, y: 0 },
                radius: 1,
                startAngle: 0,
                sweep: sign * (2 * Math.PI - 1e-5),
            })
            const { end } = segmentEndpoints(arc)
            const line = createLine(
                { x: end.x + 5e-8, y: end.y },
                { x: 2, y: 0 },
            )
            const polyline = createPolyline(
                { closed: false, segments: [arc, line] },
                tolerance,
            )
            const content = withEntities([[polyline]])

            expect(writeDxf(content)).toMatchObject({
                kind: 'rejected',
                rejections: [{ segment: 0 }],
            })

            const restored = importDxfDrawing(
                written(content, { decomposePolylines: true }),
                importOptions,
            )

            expect(restored.decision).toBe('editable')
            expect(
                curveDistance(restored.entities[0]!.value!.geometry, arc),
            ).toBeLessThanOrEqual(tolerance.distance)
            expect(restored.entities[1]!.value!.geometry).toEqual(line)
        },
    )

    it('keeps an ordinary joint gap within tolerance as a single polyline', () => {
        const polyline = createPolyline(
            {
                closed: false,
                segments: [
                    createLine({ x: 0, y: 0 }, { x: 1, y: 0 }),
                    createLine({ x: 1, y: 5e-8 }, { x: 2, y: 0 }),
                ],
            },
            tolerance,
        )
        const output = writeDxf(withEntities([[polyline]]), {
            decomposePolylines: true,
        })

        expect(output).toMatchObject({ kind: 'written', conversions: [] })

        const restored = importDxfDrawing(
            output.kind === 'written' ? output.text : '',
            importOptions,
        )

        expect(restored.decision).toBe('editable')
        expect(
            curveDistance(restored.entities[0]!.value!.geometry, polyline),
        ).toBeLessThanOrEqual(tolerance.distance)
    })

    it('rejects a polyline segment without an exact bulge, naming the entity and segment', () => {
        const content = polylineAround(2 * Math.PI - 1e-9)

        expect(writeDxf(content)).toEqual({
            kind: 'rejected',
            rejections: [
                {
                    entityId: content.entities[0]!.id,
                    segment: 1,
                    message: 'Segment has no exact LWPOLYLINE bulge.',
                },
            ],
        })
    })

    it('decomposes that polyline into LINE and ARC entities only when asked, and reports it', () => {
        const content = polylineAround(2 * Math.PI - 1e-9)
        const polyline = content.entities[0]!
        const result = writeDxf(content, { decomposePolylines: true })

        expect(result).toMatchObject({
            kind: 'written',
            conversions: [{ entityId: polyline.id, entities: 3 }],
        })

        const segments =
            polyline.geometry.type === 'polyline'
                ? polyline.geometry.segments
                : []
        const read = importDxfDrawing(
            result.kind === 'written' ? result.text : '',
            importOptions,
        ).entities

        expect(read.map(({ record }) => record.type)).toEqual([
            'LINE',
            'ARC',
            'LINE',
        ])

        for (const [index, segment] of segments.entries()) {
            expect(read[index]!.value).toMatchObject({
                color: polyline.color,
                lineweight: polyline.lineweight,
                linetype: polyline.linetype,
            })
            expect(
                curveDistance(read[index]!.value!.geometry, segment),
            ).toBeLessThanOrEqual(1e-12)
        }
    })

    it('still rejects a decomposition whose arc cannot be written as an ARC either', () => {
        const content = polylineAround(1e-17)

        expect(writeDxf(content, { decomposePolylines: true })).toEqual({
            kind: 'rejected',
            rejections: [
                {
                    entityId: content.entities[0]!.id,
                    segment: 1,
                    message:
                        'ARC angles cannot preserve the geometry within model tolerance.',
                },
            ],
        })
    })

    it('rejects an entity on a layer outside the drawing', () => {
        const content = primitivesContent()
        const stray = {
            ...content.entities[0]!,
            layerId: emptyContent().currentLayerId,
        }

        expect(() => writeDxf({ ...content, entities: [stray] })).toThrow(
            'is on a layer that is not in the drawing',
        )
    })

    it.each(DRAWING_UNITS)(
        'writes %s as $INSUNITS and $MEASUREMENT',
        (units) => {
            const header = readDxfHeader(
                tokensOf(written({ ...emptyContent(), units })),
            )

            expect(header).toEqual({
                kind: 'header',
                header: expect.objectContaining({
                    units,
                    unitCode: DRAWING_UNITS.indexOf(units),
                    measurement: IMPERIAL.includes(units) ? 0 : 1,
                }),
            })
        },
    )

    it('escapes non-ASCII layer names, emoji included, as ASCII \\U+XXXX text', () => {
        const text = written(unicodeContent())

        expect(text).toMatch(/^[\x20-\x7E\n]*$/)
        expect(text).toContain('Emoji \\U+D83D\\U+DE00')
        expect(text).toContain('\\U+041F\\U+043B\\U+0430\\U+043D')
    })

    it.each([
        ['empty', emptyContent],
        ['layered', layeredContent],
        ['primitives', primitivesContent],
        ['polylines', polylinesContent],
        ['unicode', unicodeContent],
    ])(
        'imports the written %s drawing back as an editable document',
        (_name, build) => {
            const content = build()
            const result = importDxfDrawing(written(content), importOptions)
            const document = result.document!
            const names = new Map(
                document.layers.map(({ id, name }) => [id, name]),
            )
            const current = content.layers.find(
                ({ id }) => id === content.currentLayerId,
            )!

            expect(result.decision).toBe('editable')
            expect(
                result.notes.filter(({ kind }) => kind === 'unsupported'),
            ).toEqual([])
            expect(document.units).toBe(content.units)
            // toEqual ignores the undefined IDs; the importer allocates its own.
            expect(
                document.layers.map((layer) => ({ ...layer, id: undefined })),
            ).toEqual(
                content.layers.map((layer) => ({ ...layer, id: undefined })),
            )
            expect(names.get(document.defaults.layerId)).toBe(current.name)
            expect(document.entities).toHaveLength(content.entities.length)

            for (const [index, entity] of content.entities.entries()) {
                const imported = document.entities[index]!

                expect(names.get(imported.layerId)).toBe(
                    content.layers.find(({ id }) => id === entity.layerId)!
                        .name,
                )
                expect(imported).toMatchObject({
                    color: entity.color,
                    lineweight: entity.lineweight,
                    linetype: entity.linetype,
                })
                expect(
                    curveDistance(imported.geometry, entity.geometry),
                ).toBeLessThanOrEqual(1e-12)
            }
        },
    )
})
