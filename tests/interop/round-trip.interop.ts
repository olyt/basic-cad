import { spawnSync } from 'node:child_process'
import {
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { applyChangeSet } from '../../src/document/changes/apply-change-set'
import { allocateId } from '../../src/document/model/id'
import { createAciColor } from '../../src/document/model/properties'
import { type DrawingDocument } from '../../src/document/model/schema'
import { createArc, type Curve } from '../../src/geometry/curves/curve'
import { bulgeToSegment } from '../../src/geometry/curves/bulge'
import { transformCurve } from '../../src/geometry/transform/transform'
import { writeDxf } from '../../src/dxf-io/writer/dxf-writer'
import { importDxfBytes } from '../../src/dxf-io/import/import-drawing'
import { arcAnglesFromDegrees } from '../../src/dxf-io/entities/primitives'
import { decodeText } from '../../src/file-io/text-codec'
import { curveDistance } from '../../src/test-support/curve-distance'

type Point = readonly number[]

interface Manifest {
    readonly unitCode: number
    readonly currentLayer: string
    readonly modelTolerance: { readonly distance: number }
    readonly layers: readonly {
        readonly name: string
        readonly color: number
        readonly visible: boolean
        readonly frozen: boolean
        readonly locked: boolean
        readonly lineweight: number | 'default'
    }[]
    readonly entities: readonly {
        readonly sourceType: string
        readonly geometry: Curve | null
        readonly layerName: string
        readonly color: number | 'by-layer'
        readonly lineweight: number | string
        readonly linetype: string
    }[]
}

interface Summary {
    readonly version: string
    readonly units: { readonly code: number }
    readonly current_layer: string
    readonly layers: readonly { readonly name: string }[]
    readonly spaces: readonly {
        readonly name: string
        readonly entities: readonly {
            readonly type: string
            readonly layer: string
            readonly color: number
            readonly linetype: string
            readonly lineweight: number
            readonly extrusion: Point
            readonly geometry: Record<string, unknown>
        }[]
    }[]
}

const corpus = fileURLToPath(
    new URL('../../fixtures/dxf/r2000/', import.meta.url),
)
const checker = fileURLToPath(
    new URL('../../tools/dxf-check/run.mjs', import.meta.url),
)
const fixtures = readdirSync(corpus, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.dxf'))
    .sort()
const output = mkdtempSync(join(tmpdir(), 'basic-cad-interop-'))
const LINEWEIGHT_CODES: Readonly<Record<string, number>> = {
    'by-layer': -1,
    'by-block': -2,
    default: -3,
}
const LINETYPE_NAMES: Readonly<Record<string, string>> = {
    'by-layer': 'ByLayer',
    'by-block': 'ByBlock',
    continuous: 'Continuous',
}

afterAll(() => rmSync(output, { recursive: true, force: true }))

/** Imports a corpus fixture with its expected-results manifest. */
function readFixture(path: string) {
    const source = join(corpus, path)
    const manifest = JSON.parse(
        readFileSync(source.replace(/\.dxf$/, '.expected.json'), 'utf8'),
    ) as Manifest
    const imported = importDxfBytes(readFileSync(source), {
        fileName: basename(path),
        namespace: 'interop',
        modelTolerance: manifest.modelTolerance,
        codec: decodeText,
    })

    return { imported, manifest }
}

/** Writes the document, runs dxf:check on it and returns ezdxf's summary. */
function exportAndCheck(document: DrawingDocument, name: string): Summary {
    const written = writeDxf({
        units: document.units,
        modelTolerance: document.modelTolerance,
        layers: document.layers,
        currentLayerId: document.defaults.layerId,
        entities: document.entities,
    })

    if (written.kind !== 'written') {
        throw new Error(JSON.stringify(written.rejections))
    }

    const target = join(output, name.replaceAll('/', '-'))

    writeFileSync(target, written.text)

    const result = spawnSync(process.execPath, [checker, target], {
        encoding: 'utf8',
    })

    expect(result.status, result.stderr).toBe(0)

    return JSON.parse(result.stdout) as Summary
}

/** A 2D point from ezdxf's [x, y, z], which must lie in the drawing plane. */
function planar([x, y, z]: Point) {
    expect(z).toBe(0)

    return { x: x!, y: y! }
}

/** Turns ezdxf's view of an entity back into a kernel curve for comparison. */
function curveOf(type: string, geometry: Record<string, unknown>): Curve {
    const center = () => planar(geometry.center as Point)

    switch (type) {
        case 'LINE':
            return {
                type: 'line',
                start: planar(geometry.start as Point),
                end: planar(geometry.end as Point),
            }
        case 'CIRCLE':
            return {
                type: 'circle',
                center: center(),
                radius: geometry.radius as number,
            }
        case 'ARC':
            return {
                type: 'arc',
                center: center(),
                radius: geometry.radius as number,
                ...arcAnglesFromDegrees(
                    geometry.start_angle as number,
                    geometry.end_angle as number,
                )!,
            }
        default:
            return polylineOf(geometry)
    }
}

/** Rebuilds LWPOLYLINE segments from ezdxf's vertices and bulges. */
function polylineOf(geometry: Record<string, unknown>): Curve {
    const vertices = geometry.vertices as readonly {
        x: number
        y: number
        bulge: number
    }[]
    const closed = geometry.closed as boolean
    const count = closed ? vertices.length : vertices.length - 1

    expect([geometry.elevation, geometry.constant_width]).toEqual([0, 0])

    return {
        type: 'polyline',
        closed,
        segments: vertices.slice(0, count).map((vertex, index) => {
            const next = vertices[(index + 1) % vertices.length]!

            return bulgeToSegment({
                start: { x: vertex.x, y: vertex.y },
                end: { x: next.x, y: next.y },
                bulge: vertex.bulge,
            })
        }),
    }
}

/** How the writer stores a layer, as ezdxf reports it. */
function writtenLayer(layer: Manifest['layers'][number]) {
    return {
        name: layer.name,
        color: layer.visible ? layer.color : -layer.color,
        off: !layer.visible,
        frozen: layer.frozen,
        locked: layer.locked,
        linetype: 'Continuous',
        lineweight: LINEWEIGHT_CODES[layer.lineweight] ?? layer.lineweight,
    }
}

describe('DXF interop round trip', () => {
    it('renders a nearly complete ARC in ezdxf across all four quadrants', () => {
        const { imported } = readFixture('ezdxf/primitives-mm.dxf')
        const doc = imported.document!
        const source = doc.entities.find(
            ({ geometry }) => geometry.type === 'arc',
        )!
        const geometry = createArc({
            center: { x: 0, y: 0 },
            radius: 10,
            startAngle: 1.718,
            sweep: 2 * Math.PI - 2 ** -50,
        })
        const edited = applyChangeSet(doc, {
            documentId: doc.id,
            baseRevision: doc.revision,
            entities: { updates: [{ ...source, geometry }] },
        })
        const name = 'nearly-complete-arc.dxf'

        exportAndCheck(edited, name)

        const python = join(
            dirname(checker),
            '.venv',
            process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
        )
        const probe = [
            'import ezdxf, json, sys',
            'arc = ezdxf.readfile(sys.argv[1]).modelspace().query("ARC")[0]',
            'points = list(arc.flattening(0.01))',
            'print(json.dumps([(p.x, p.y) for p in points]))',
        ].join('\n')
        const result = spawnSync(python, ['-c', probe, join(output, name)], {
            encoding: 'utf8',
        })

        expect(result.status, result.stderr).toBe(0)

        const points = JSON.parse(result.stdout) as [number, number][]

        for (const axis of [0, 1] as const) {
            const values = points.map((point) => point[axis])

            expect(Math.min(...values)).toBeLessThan(-9.98)
            expect(Math.max(...values)).toBeGreaterThan(9.98)
        }
    })

    it.each(fixtures)(
        're-exports %s as a file that ezdxf checks clean and reads as expected',
        (path) => {
            const { manifest, imported } = readFixture(path)

            expect(imported.document, path).toBeDefined()

            const summary = exportAndCheck(imported.document!, path)

            expect(summary).toMatchObject({
                version: 'AC1015',
                units: { code: manifest.unitCode },
                current_layer: manifest.currentLayer,
            })

            const layers = new Map(
                summary.layers.map((layer) => [layer.name, layer]),
            )

            for (const layer of manifest.layers) {
                expect(layers.get(layer.name), layer.name).toEqual(
                    writtenLayer(layer),
                )
            }

            const extra = [...layers.keys()].filter(
                (name) => !manifest.layers.some((layer) => layer.name === name),
            )

            // ezdxf adds Defpoints while loading a file that has none; no other layer may appear.
            expect(extra.filter((name) => name !== 'Defpoints')).toEqual([])

            const expected = manifest.entities.filter(
                ({ geometry }) => geometry !== null,
            )
            const model = summary.spaces.find(
                ({ name }) => name === '*Model_Space',
            )!

            expect(model.entities.map(({ type }) => type)).toEqual(
                expected.map(({ sourceType }) => sourceType),
            )

            for (const [index, entity] of model.entities.entries()) {
                const item = expected[index]!

                expect(entity).toMatchObject({
                    layer: item.layerName,
                    color: item.color === 'by-layer' ? 256 : item.color,
                    linetype: LINETYPE_NAMES[item.linetype],
                    lineweight:
                        LINEWEIGHT_CODES[item.lineweight] ?? item.lineweight,
                    extrusion: [0, 0, 1],
                })
                expect(
                    curveDistance(
                        curveOf(entity.type, entity.geometry),
                        item.geometry!,
                    ),
                ).toBeLessThanOrEqual(manifest.modelTolerance.distance)
            }
        },
    )

    it.each(['ezdxf/primitives-mm.dxf', 'ezdxf/polylines-inch.dxf'])(
        'exports the edited document for %s',
        (path) => {
            const { imported, manifest } = readFixture(path)

            if (imported.decision !== 'editable') {
                throw new Error(`Expected an editable fixture: ${path}`)
            }

            const { document } = imported
            const allocated = allocateId('layer', imported.idState)
            const layer = {
                ...document.layers.find(({ name }) => name === '0')!,
                id: allocated.id,
                name: 'Revised',
                color: createAciColor(3),
            }
            let state = allocated.nextState
            const copies = document.entities.map(({ geometry }) => {
                const next = allocateId('entity', state)

                state = next.nextState

                return { ...document.defaults, id: next.id, geometry }
            })
            const added = applyChangeSet(document, {
                documentId: document.id,
                baseRevision: document.revision,
                layers: { creates: [layer] },
                entities: { creates: copies },
                settings: {
                    units: document.units,
                    modelTolerance: document.modelTolerance,
                    defaultLineweight: document.defaultLineweight,
                    defaults: { ...document.defaults, layerId: layer.id },
                },
            })
            const move = {
                transform: { type: 'move', offset: { x: 12, y: -7 } },
                modelTolerance: added.modelTolerance,
            } as const
            const edited = applyChangeSet(added, {
                documentId: added.id,
                baseRevision: added.revision,
                entities: {
                    deletes: document.entities.map(({ id }) => id),
                    updates: copies.map((entity) => ({
                        ...entity,
                        layerId: layer.id,
                        geometry: transformCurve(entity.geometry, move),
                        lineweight: 35,
                    })),
                },
            })
            const summary = exportAndCheck(edited, `edited-${basename(path)}`)
            const model = summary.spaces.find(
                ({ name }) => name === '*Model_Space',
            )!

            expect(summary.current_layer).toBe('Revised')
            expect(summary.units.code).toBe(manifest.unitCode)
            expect(summary.layers).toContainEqual(
                expect.objectContaining({ name: 'Revised', color: 3 }),
            )
            expect(model.entities.map(({ type }) => type)).toEqual(
                manifest.entities.map(({ sourceType }) => sourceType),
            )

            for (const [index, entity] of model.entities.entries()) {
                const expected = transformCurve(
                    manifest.entities[index]!.geometry!,
                    move,
                )

                expect(entity).toMatchObject({
                    layer: 'Revised',
                    color: 256,
                    lineweight: 35,
                })
                expect(
                    curveDistance(
                        curveOf(entity.type, entity.geometry),
                        expected,
                    ),
                ).toBeLessThanOrEqual(manifest.modelTolerance.distance)
            }
        },
    )
})
