import { readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { writeDxf } from '../src/dxf-io/dxf-writer'
import { importDxfBytes, importDxfDrawing } from '../src/dxf-io/import-drawing'
import { decodeText } from '../src/file-io/text-codec'
import { curveDistance } from '../src/test-support/curve-distance'

const corpus = fileURLToPath(new URL('../fixtures/dxf/r2000/', import.meta.url))
const fixtures = readdirSync(corpus, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.dxf'))
    .sort()

/** Imports a corpus fixture with its manifest's model tolerance. */
function importFixture(path: string) {
    const source = join(corpus, path)
    const { modelTolerance } = JSON.parse(
        readFileSync(source.replace(/\.dxf$/, '.expected.json'), 'utf8'),
    ) as { modelTolerance: { distance: number } }
    const options = {
        fileName: basename(path),
        namespace: 'corpus',
        modelTolerance,
    }

    return {
        options,
        result: importDxfBytes(readFileSync(source), {
            ...options,
            codec: decodeText,
        }),
    }
}

describe('DXF writer fixture round trip', () => {
    it.each(fixtures)(
        'rewrites the %s entities within model tolerance',
        (path) => {
            const { options, result } = importFixture(path)
            const { document } = result

            expect(document, 'imported document').toBeDefined()

            const { layers, entities, defaults } = document!
            const output = writeDxf({
                layers,
                currentLayerId: defaults.layerId,
                entities,
            })

            expect(output.kind).toBe('written')

            const reread = importDxfDrawing(
                output.kind === 'written' ? output.text : '',
                { ...options, namespace: 'rewritten' },
            ).entities
            const names = new Map(layers.map(({ id, name }) => [id, name]))

            expect(reread).toHaveLength(entities.length)

            for (const [index, entity] of entities.entries()) {
                const { geometry, ...properties } = reread[index]!.value!

                expect(properties).toEqual({
                    layerName: names.get(entity.layerId),
                    color: entity.color,
                    lineweight: entity.lineweight,
                    linetype: entity.linetype,
                })
                expect(
                    curveDistance(geometry, entity.geometry),
                ).toBeLessThanOrEqual(options.modelTolerance.distance)
            }
        },
    )
})
