import { type EntityId } from '../document/id'
import {
    type DrawingDocument,
    type Entity,
    type Layer,
} from '../document/schema'
import {
    createSpatialIndex,
    type SpatialIndex,
} from '../document/spatial-index'
import { type BoundingBox } from '../geometry/bounds'
import { closestPoint } from '../geometry/closest'
import { type Vector2 } from '../geometry/vector'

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

interface Hit {
    readonly id: EntityId
    readonly distance: number
}

const pickModels = new WeakMap<DrawingDocument, PickModel>()

/** The document's pick model, built on its first pick. */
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

/** Whether the layer is shown, so its entities can be picked. */
function isShown(layer: Layer): boolean {
    return layer.visible && !layer.frozen
}

/** The square around the pick point that holds everything within the tolerance. */
function pickBox({ point, tolerance }: WorldPick): BoundingBox {
    return {
        min: { x: point.x - tolerance, y: point.y - tolerance },
        max: { x: point.x + tolerance, y: point.y + tolerance },
    }
}

/** The entities near the pick point on shown layers, in drawing order. */
function candidates(document: DrawingDocument, pick: WorldPick): Entity[] {
    const { index, entities } = pickModel(document)
    const shown = new Set(document.layers.filter(isShown).map(({ id }) => id))

    return index
        .query(pickBox(pick))
        .flatMap((id) => entities.get(id) ?? [])
        .filter(({ layerId }) => shown.has(layerId))
}

/** The entity nearest the pick point within the tolerance, if any; on a tie the first in drawing order wins. Hidden and frozen layers can't be picked. */
export function pickEntity(
    document: DrawingDocument,
    pick: WorldPick,
): EntityId | undefined {
    let nearest: Hit | undefined

    for (const { id, geometry } of candidates(document, pick)) {
        const { distance } = closestPoint(geometry, pick.point)
        const within = distance <= pick.tolerance
        const closer = distance < (nearest?.distance ?? Infinity)

        if (within && closer) {
            nearest = { id, distance }
        }
    }

    return nearest?.id
}
