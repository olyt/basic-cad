import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../../document/model/document'
import { admitDocument } from '../../document/admission/document-admission'
import { createIdState, parseId } from '../../document/model/id'
import {
    createAciColor,
    type EntityColor,
} from '../../document/model/properties'
import { type Layer } from '../../document/model/schema'
import {
    createCircle,
    createLine,
    type Curve,
} from '../../geometry/curves/curve'
import { drawingContent } from '../drawing-content'

const { document: empty } = createEmptyDocument(createIdState('content', 0), {
    modelTolerance: { distance: 1e-7 },
})
const zero = empty.layers[0]!
const INK = '#f2f6fa'
const RED = '#ff0000'
const GREEN = '#00ff00'
const AROUND_ORIGIN = { min: { x: -10, y: -10 }, max: { x: 10, y: 10 } }

/** A layer like layer 0 with the given name and properties. */
function layer(name: string, properties: Partial<Layer>): Layer {
    return {
        ...zero,
        id: parseId('layer', `layer:${name}:0`),
        name,
        ...properties,
    }
}

const red = layer('Red', { color: createAciColor(1) })
const hidden = layer('Hidden', { visible: false })
const frozen = layer('Frozen', { frozen: true })
const locked = layer('Locked', { locked: true })

/** An entity on a layer, BYLAYER unless a color is given. */
interface Placed {
    readonly geometry: Curve
    readonly layer: Layer
    readonly color?: EntityColor
}

/** A drawing of the placed entities, with IDs entity:content:0, 1, … */
function drawing(placed: readonly Placed[]) {
    return admitDocument({
        ...empty,
        layers: [zero, red, hidden, frozen, locked],
        entities: placed.map(({ geometry, layer, color }, index) => ({
            ...empty.defaults,
            id: parseId('entity', `entity:content:${index}`),
            layerId: layer.id,
            color: color ?? 'by-layer',
            geometry,
        })),
    })
}

const inside = createLine({ x: 0, y: 0 }, { x: 5, y: 0 })
const crossing = createCircle({ x: 12, y: 0 }, 3)
const outside = createLine({ x: 20, y: 20 }, { x: 30, y: 20 })

describe('drawing content', () => {
    it('holds the entities that reach into the box, in drawing order', () => {
        const document = drawing([
            { geometry: outside, layer: zero },
            { geometry: crossing, layer: zero },
            { geometry: inside, layer: zero },
        ])

        expect(
            drawingContent(document, {
                bounds: AROUND_ORIGIN,
                drafts: [],
                selection: [],
            }).curves,
        ).toEqual([
            { curve: crossing, color: INK },
            { curve: inside, color: INK },
        ])
    })

    it('leaves out hidden and frozen layers, and colors BYLAYER with the layer', () => {
        const document = drawing([
            { geometry: inside, layer: hidden },
            { geometry: inside, layer: frozen },
            { geometry: inside, layer: locked },
            { geometry: inside, layer: red },
            { geometry: inside, layer: red, color: createAciColor(3) },
            { geometry: inside, layer: hidden, color: createAciColor(3) },
        ])

        expect(
            drawingContent(document, {
                bounds: AROUND_ORIGIN,
                drafts: [],
                selection: [],
            }).curves,
        ).toEqual([
            { curve: inside, color: INK },
            { curve: inside, color: RED },
            { curve: inside, color: GREEN },
        ])
    })

    it('adds the drafts on shown layers after the drawing', () => {
        const document = drawing([{ geometry: inside, layer: zero }])
        const draft = createLine({ x: 1, y: 1 }, { x: 2, y: 2 })

        expect(
            drawingContent(document, {
                bounds: AROUND_ORIGIN,
                drafts: [
                    { geometry: draft, layerId: red.id, color: 'by-layer' },
                    { geometry: draft, layerId: hidden.id, color: 'by-layer' },
                ],
                selection: [],
            }).curves,
        ).toEqual([
            { curve: inside, color: INK },
            { curve: draft, color: RED },
        ])
    })

    it('gives the curves of the selected entities in view on shown layers', () => {
        const document = drawing([
            { geometry: inside, layer: zero },
            { geometry: crossing, layer: zero },
            { geometry: outside, layer: zero },
            { geometry: inside, layer: hidden },
        ])
        const selection = [0, 2, 3].map((index) =>
            parseId('entity', `entity:content:${index}`),
        )

        expect(
            drawingContent(document, {
                bounds: AROUND_ORIGIN,
                drafts: [],
                selection,
            }).selected,
        ).toEqual([inside])
    })
})
