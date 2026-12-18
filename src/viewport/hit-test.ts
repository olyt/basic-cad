import { type EntityId, type LayerId } from '../document/model/id'
import {
    type DrawingDocument,
    type Entity,
    type Layer,
} from '../document/model/schema'
import {
    createSpatialIndex,
    type SpatialIndex,
} from '../document/spatial/spatial-index'
import { type BoundingBox } from '../geometry/queries/bounds'
import { closestPoint } from '../geometry/queries/closest'
import { type Vector2 } from '../geometry/math/vector'

/** A left click in world units: the point, and how far from it an entity still counts as hit. */
export interface WorldPick {
    readonly point: Vector2
    readonly tolerance: number
}

/** A document's spatial index, and its entities by ID. */
interface PickModel {
    readonly index: SpatialIndex
    readonly entities: ReadonlyMap<EntityId, Entity>
}

/** How far an item is from the pick point, and how far still counts. */
export interface Nearness<Item> {
    readonly measure: (item: Item) => number
    readonly tolerance: number
}

const pickModels = new WeakMap<DrawingDocument, PickModel>()

/** The document's pick model, built on its first use. */
function pickModel(document: DrawingDocument): PickModel {
    const built = pickModels.get(document)

    if (built !== undefined) {
        return built
    }

    const model = {
        index: createSpatialIndex(document),
        entities: new Map(
            document.entities.map((entity) => [entity.id, entity]),
        ),
    }

    pickModels.set(document, model)

    return model
}

/** Whether the layer is shown, so its entities are drawn and can be picked, snapped to and fitted in the view. */
export function isShown(layer: Layer): boolean {
    return layer.visible && !layer.frozen
}

/** The square around the pick point that holds everything within the tolerance. */
function pickBox({ point, tolerance }: WorldPick): BoundingBox {
    return {
        min: { x: point.x - tolerance, y: point.y - tolerance },
        max: { x: point.x + tolerance, y: point.y + tolerance },
    }
}

/** The IDs of the shown layers. */
export function shownLayerIds(document: DrawingDocument): Set<LayerId> {
    return new Set(document.layers.filter(isShown).map(({ id }) => id))
}

/** The entities on shown layers whose bounds overlap the box, in drawing order, found through the spatial index. */
export function shownEntitiesIn(
    document: DrawingDocument,
    box: BoundingBox,
): Entity[] {
    const { index, entities } = pickModel(document)
    const shown = shownLayerIds(document)

    return index
        .query(box)
        .flatMap((id) => entities.get(id) ?? [])
        .filter(({ layerId }) => shown.has(layerId))
}

/** The entities whose bounds come within the tolerance of the pick point, on shown layers, in drawing order. */
export function entitiesNear(
    document: DrawingDocument,
    pick: WorldPick,
): Entity[] {
    return shownEntitiesIn(document, pickBox(pick))
}

/** The item nearest the pick point within the tolerance, if any; on a tie the first wins. */
export function nearestWithin<Item>(
    items: readonly Item[],
    { measure, tolerance }: Nearness<Item>,
): Item | undefined {
    let nearest: Item | undefined
    let nearestDistance = Infinity

    for (const item of items) {
        const distance = measure(item)
        const within = distance <= tolerance
        const closer = distance < nearestDistance

        if (within && closer) {
            nearest = item
            nearestDistance = distance
        }
    }

    return nearest
}

/** The entity nearest the pick point within the tolerance, if any; on a tie the first in drawing order wins. Hidden and frozen layers can't be picked. */
export function pickEntity(
    document: DrawingDocument,
    pick: WorldPick,
): EntityId | undefined {
    const hit = nearestWithin(entitiesNear(document, pick), {
        measure: ({ geometry }) => closestPoint(geometry, pick.point).distance,
        tolerance: pick.tolerance,
    })

    return hit?.id
}
