import { readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { importDxfBytes } from '../../src/dxf-io/import/import-drawing'
import { decodeText } from '../../src/file-io/text-codec'

interface Manifest {
    readonly editable: boolean
    readonly units: string
    readonly sourceVersion: string
    readonly currentLayer: string
    readonly modelTolerance: { readonly distance: number }
    readonly layers: readonly { readonly name: string }[]
    readonly entities: readonly {
        readonly handle: string
        readonly sourceType: string
        readonly classification: string
        readonly layerName: string
        readonly color: unknown
        readonly lineweight: unknown
        readonly linetype: string
    }[]
    readonly nativeQuirks?: {
        readonly missingEntityOwners: readonly string[]
        readonly ownerlessPlotSettings: string
    }
}

const corpus = fileURLToPath(
    new URL('../../fixtures/dxf/r2000/', import.meta.url),
)
const fixtures = readdirSync(corpus, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.dxf'))
    .sort()

function importFixture(path: string) {
    const source = join(corpus, path)
    const manifest = JSON.parse(
        readFileSync(source.replace(/\.dxf$/, '.expected.json'), 'utf8'),
    ) as Manifest
    const result = importDxfBytes(readFileSync(source), {
        fileName: basename(path),
        namespace: 'corpus',
        modelTolerance: manifest.modelTolerance,
        codec: decodeText,
    })

    return { manifest, result }
}

describe('DXF fixture admission', () => {
    it('rejects a binary DXF at the byte entry point', () => {
        const result = importDxfBytes(
            Buffer.from('AutoCAD Binary DXF\r\n\x1a\0'),
            {
                fileName: 'binary.dxf',
                namespace: 'binary',
                modelTolerance: { distance: 1e-7 },
                codec: decodeText,
            },
        )

        expect(result.decision).toBe('reject')
        expect(result.notes).toEqual([
            expect.objectContaining({
                kind: 'unsupported',
                message: expect.stringMatching(/binary/i),
            }),
        ])
    })

    it.each(fixtures)(
        'makes the expected file-wide decision for %s',
        (path) => {
            const { manifest, result } = importFixture(path)

            expect(result.decision).toBe(
                manifest.editable ? 'editable' : 'read-only-preview',
            )
            expect(
                result.entities.map(({ record, handle, classification }) => [
                    record.type,
                    handle,
                    classification,
                ]),
            ).toEqual(
                manifest.entities.map(
                    ({ sourceType, handle, classification }) => [
                        sourceType,
                        handle,
                        classification,
                    ],
                ),
            )

            if (manifest.nativeQuirks) {
                const { missingEntityOwners, ownerlessPlotSettings } =
                    manifest.nativeQuirks
                const missing = result.notes.filter(
                    ({ kind, code }) => kind === 'metadata' && code === 330,
                )

                expect(missing.map(({ handle }) => handle)).toEqual([
                    ...missingEntityOwners,
                    ownerlessPlotSettings,
                ])
                expect(result.notes).toContainEqual(
                    expect.objectContaining({
                        kind: 'unsupported',
                        handle: ownerlessPlotSettings,
                        recordType: 'PLOTSETTINGS',
                    }),
                )
            }

            if (!manifest.editable) {
                expect(result.idState).toBeUndefined()
                expect(
                    result.entities.some(({ value }) => value !== undefined),
                ).toBe(true)

                return
            }

            const doc = result.document!
            const layerNames = new Map(
                doc.layers.map(({ id, name }) => [id, name]),
            )

            expect(result.idState?.namespace).toBe('corpus')
            expect(doc.units).toBe(manifest.units)
            expect(doc.modelTolerance).toEqual(manifest.modelTolerance)
            expect(doc.layers).toMatchObject(manifest.layers)
            expect(layerNames.get(doc.defaults.layerId)).toBe(
                manifest.currentLayer,
            )
            expect(doc.sources).toMatchObject([
                {
                    fileName: basename(path),
                    version: manifest.sourceVersion,
                    format: 'dxf',
                },
            ])
            expect(doc.entities.map(({ geometry }) => geometry)).toEqual(
                result.entities.map(({ value }) => value?.geometry),
            )
            expect(
                doc.entities.map(
                    ({ layerId, source, color, lineweight, linetype }) => ({
                        source,
                        layerName: layerNames.get(layerId),
                        color,
                        lineweight,
                        linetype,
                    }),
                ),
            ).toEqual(
                manifest.entities.map(
                    ({ handle, layerName, color, lineweight, linetype }) => ({
                        source: { sourceId: doc.sources[0]!.id, handle },
                        layerName,
                        color,
                        lineweight,
                        linetype,
                    }),
                ),
            )
        },
    )
})
