import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { admitDocument } from '../../document/admission/document-admission'
import { createIdState, parseId } from '../../document/model/id'
import { type Layer } from '../../document/model/schema'
import {
    createCircle,
    createLine,
    type Curve,
} from '../../geometry/curves/curve'
import { visibleExtents } from '../extents'

const { document: empty } = createEmptyDocument(createIdState('extents', 0), {
    modelTolerance: { distance: 1e-7 },
})
const zero = empty.layers[0]!

/** A layer like layer 0 with the given name and properties. */
function layer(name: string, properties: Partial<Layer>): Layer {
    return {
        ...zero,
        id: parseId('layer', `layer:${name}:0`),
        name,
        ...properties,
    }
}

const hidden = layer('Hidden', { visible: false })
const frozen = layer('Frozen', { frozen: true })
const locked = layer('Locked', { locked: true })

/** A drawing with each curve on its layer. */
function drawing(entities: readonly [Curve, Layer][]) {
    return admitDocument({
        ...empty,
        layers: [zero, hidden, frozen, locked],
        entities: entities.map(([geometry, { id }], index) => ({
            ...empty.defaults,
            id: parseId('entity', `entity:extents:${index}`),
            layerId: id,
            geometry,
        })),
    })
}

const far = createLine({ x: -100, y: -100 }, { x: -90, y: -90 })

describe('visible extents', () => {
    it('holds the curves on shown layers, locked ones included, and the extra curves', () => {
        const document = drawing([
            [createLine({ x: 0, y: 0 }, { x: 10, y: 5 }), zero],
            [createCircle({ x: 20, y: 0 }, 2), zero],
            [far, hidden],
            [far, frozen],
            [createLine({ x: 30, y: 30 }, { x: 31, y: 31 }), locked],
        ])
        const extra = createLine({ x: -5, y: 1 }, { x: 0, y: 1 })

        expect(visibleExtents(document, [])).toEqual({
            min: { x: 0, y: -2 },
            max: { x: 31, y: 31 },
        })
        expect(visibleExtents(document, [extra])).toEqual({
            min: { x: -5, y: -2 },
            max: { x: 31, y: 31 },
        })
    })

    it('is undefined when nothing is visible', () => {
        const hiddenOnly = drawing([
            [far, hidden],
            [far, frozen],
        ])

        expect(visibleExtents(empty, [])).toBeUndefined()
        expect(visibleExtents(hiddenOnly, [])).toBeUndefined()
        expect(visibleExtents(empty, [far])).toEqual({
            min: { x: -100, y: -100 },
            max: { x: -90, y: -90 },
        })
    })
})
