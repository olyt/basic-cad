import { type EntityId, type LayerId } from '../document/model/id'
import { type AciColor } from '../document/model/properties'
import { type DrawingDocument, type Entity } from '../document/model/schema'
import { type BoundingBox } from '../geometry/queries/bounds'
import { aciCss } from './aci-colors'
import { type InkedCurve } from './curves'
import { isShown, shownEntitiesIn } from './hit-test'
import { type SceneContent } from './viewport-engine'

/** What colors an entity on screen: its geometry, layer and color. */
export type InkableEntity = Pick<Entity, 'geometry' | 'layerId' | 'color'>

/** The part of the drawing to show: a box, entities not in the drawing yet, such as the running command's, and the selection. */
export interface DrawingWindow {
    readonly bounds: BoundingBox
    readonly drafts: readonly InkableEntity[]
    readonly selection: readonly EntityId[]
}

/** The entity's curve in its color, or nothing when its layer isn't shown. BYLAYER takes the layer's color. */
function inked(
    entity: InkableEntity,
    layerColors: ReadonlyMap<LayerId, AciColor>,
): InkedCurve[] {
    const layerColor = layerColors.get(entity.layerId)

    if (layerColor === undefined) {
        return []
    }

    const color = entity.color === 'by-layer' ? layerColor : entity.color

    return [{ curve: entity.geometry, color: aciCss(color) }]
}

/** The drawing's entities in the box and the drafts, in their colors, with the selected entities' curves; hidden and frozen layers are left out. */
export function drawingContent(
    document: DrawingDocument,
    { bounds, drafts, selection }: DrawingWindow,
): SceneContent {
    const layerColors = new Map(
        document.layers.filter(isShown).map(({ id, color }) => [id, color]),
    )
    const inView = shownEntitiesIn(document, bounds)
    const selected = new Set(selection)

    return {
        curves: [...inView, ...drafts].flatMap((entity) =>
            inked(entity, layerColors),
        ),
        selected: inView
            .filter(({ id }) => selected.has(id))
            .map(({ geometry }) => geometry),
    }
}
