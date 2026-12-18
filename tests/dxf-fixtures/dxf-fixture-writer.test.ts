import { readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { writeDxf } from '../../src/dxf-io/writer/dxf-writer'
import {
    importDxfBytes,
    importDxfDrawing,
} from '../../src/dxf-io/import/import-drawing'
import { decodeText } from '../../src/file-io/text-codec'
import { curveDistance } from '../../src/test-support/curve-distance'

const corpus = fileURLToPath(
    new URL('../../fixtures/dxf/r2000/', import.meta.url),
)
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
        'rewrites %s as an editable drawing with entities within model tolerance',
        (path) => {
            const { options, result } = importFixture(path)
            const { document } = result

            expect(document, 'imported document').toBeDefined()

            const { units, modelTolerance, layers, entities, defaults } =
                document!
            const output = writeDxf({
                units,
                modelTolerance,
                layers,
                currentLayerId: defaults.layerId,
                entities,
            })

            expect(output.kind).toBe('written')

            const rewritten = importDxfDrawing(
                output.kind === 'written' ? output.text : '',
                { ...options, namespace: 'rewritten' },
            )
            const reread = rewritten.entities
            const names = new Map(layers.map(({ id, name }) => [id, name]))

            // The rewrite drops source quirks, so even preview-only fixtures come back editable.
            expect(rewritten.decision).toBe('editable')
            expect(rewritten.document?.units).toBe(units)
            expect(rewritten.document?.layers.map(({ name }) => name)).toEqual(
                layers.map(({ name }) => name),
            )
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
