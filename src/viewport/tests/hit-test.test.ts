import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { admitDocument } from '../../document/admission/document-admission'
import { createIdState, parseId, type LayerId } from '../../document/model/id'
import { type Entity, type Layer } from '../../document/model/schema'
import { createLine } from '../../geometry/curves/curve'
import { type Vector2 } from '../../geometry/math/vector'
import { pickEntity, type WorldPick } from '../hit-test'

const { document: empty } = createEmptyDocument(createIdState('pick', 0), {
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

/** A horizontal line at height y from x = `from` to x = `from` + 10 on the layer. */
function line(
    name: string,
    { y, layerId, from = 0 }: { y: number; layerId: LayerId; from?: number },
): Entity {
    return {
        ...empty.defaults,
        id: parseId('entity', `entity:${name}:0`),
        layerId,
        geometry: createLine({ x: from, y }, { x: from + 10, y }),
    }
}

const document = admitDocument({
    ...empty,
    layers: [zero, hidden, frozen, locked],
    entities: [
        line('low', { y: 0, layerId: zero.id }),
        line('high', { y: 3, layerId: zero.id }),
        line('hidden', { y: 1, layerId: hidden.id }),
        line('frozen', { y: -1, layerId: frozen.id }),
        line('locked', { y: 0, layerId: locked.id, from: 20 }),
    ],
})

/** The point (x, y). */
function at(x: number, y: number): Vector2 {
    return { x, y }
}

/** The name part of the ID of the entity picked in the drawing, if any. */
function picked(pick: WorldPick, drawing = document) {
    return pickEntity(drawing, pick)?.split(':')[1]
}

describe('hit test', () => {
    it('picks the nearest entity within the tolerance', () => {
        expect(picked({ point: at(5, 0.4), tolerance: 1 })).toBe('low')
        expect(picked({ point: at(5, 2.2), tolerance: 1 })).toBe('high')
        expect(picked({ point: at(5, 2.2), tolerance: 3 })).toBe('high')
        expect(picked({ point: at(12, 0), tolerance: 2 })).toBe('low')
    })

    it('picks nothing when every entity is beyond the tolerance', () => {
        expect(picked({ point: at(5, 1.6), tolerance: 1 })).toBeUndefined()
        expect(picked({ point: at(12.5, 0), tolerance: 2 })).toBeUndefined()
        expect(picked({ point: at(11, 1), tolerance: 1.2 })).toBeUndefined()
        expect(picked({ point: at(5, 0), tolerance: 1 }, empty)).toBeUndefined()
    })

    it('counts an entity exactly at the tolerance, and gives a tie to the first in drawing order', () => {
        expect(picked({ point: at(5, 1.5), tolerance: 1.5 })).toBe('low')
        expect(picked({ point: at(5, 1.5), tolerance: 1.4 })).toBeUndefined()
    })

    it('skips entities on hidden and frozen layers but picks those on locked ones', () => {
        expect(picked({ point: at(5, 1.2), tolerance: 2 })).toBe('low')
        expect(picked({ point: at(5, -0.9), tolerance: 1 })).toBe('low')
        expect(picked({ point: at(5, -0.9), tolerance: 0.5 })).toBeUndefined()
        expect(picked({ point: at(25, 0.5), tolerance: 1 })).toBe('locked')
    })

    it('picks from the document it is given after the drawing changes', () => {
        const edited = admitDocument({
            ...document,
            entities: document.entities.slice(1),
        })

        expect(picked({ point: at(5, 1.2), tolerance: 2 })).toBe('low')
        expect(picked({ point: at(5, 1.2), tolerance: 2 }, edited)).toBe('high')
    })
})
