import { type EntityId } from '../../document/model/id'
import {
    type EntityColor,
    type EntityLineweight,
    type Linetype,
    type LineweightMode,
} from '../../document/model/properties'
import { type Entity } from '../../document/model/schema'
import { type BulgeSegment } from '../../geometry/curves/bulge'
import {
    type Arc,
    type Circle,
    type Line,
    type Polyline,
} from '../../geometry/curves/curve'
import { type ModelTolerance } from '../../geometry/math/tolerance'
import { type Vector2 } from '../../geometry/math/vector'
import { exportArcAngles } from './arc-export'
import { type DxfGroup } from './group-writer'
import { checkPolylineVertices } from './polyline-export'

export interface DxfExportOptions {
    // Preserve a polyline that cannot share DXF vertices by writing its original segments separately.
    readonly decomposePolylines?: boolean
}

interface DxfPlanOptions extends DxfExportOptions {
    readonly modelTolerance: ModelTolerance
}

export interface DxfRejection {
    readonly entityId: EntityId
    // Zero-based polyline segment, when one segment is the cause.
    readonly segment?: number
    readonly message: string
}

export interface DxfConversion {
    readonly entityId: EntityId
    readonly entities: number
    readonly message: string
}

export interface EntityRecord {
    readonly entity: Entity
    readonly type: string
    readonly geometry: readonly DxfGroup[]
}

export interface Placement {
    readonly handle: string
    readonly owner: string
    readonly layer: string
}

// What one entity becomes: records to write, or the reasons it cannot be written.
export type EntityPlan =
    | {
          readonly records: readonly EntityRecord[]
          readonly conversion?: DxfConversion
      }
    | { readonly rejections: readonly DxfRejection[] }

const BY_LAYER_COLOR = 256
const CLOSED = 1
const LINEWEIGHT_CODES: Readonly<Record<LineweightMode, number>> = {
    'by-layer': -1,
    'by-block': -2,
    default: -3,
}
const LINETYPE_NAMES: Readonly<Record<Linetype, string>> = {
    'by-layer': 'ByLayer',
    'by-block': 'ByBlock',
    continuous: 'Continuous',
}
const ARC_MESSAGE =
    'ARC angles cannot preserve the geometry within model tolerance.'

/** Lineweight in hundredths of a millimeter, or the code of an inherited or default mode. */
export function lineweightCode(lineweight: EntityLineweight): number {
    return typeof lineweight === 'number'
        ? lineweight
        : LINEWEIGHT_CODES[lineweight]
}

/** ACI color, with 256 for BYLAYER. */
function colorCode(color: EntityColor): number {
    return color === 'by-layer' ? BY_LAYER_COLOR : color
}

/** X, Y and a zero Z under one point code. */
function point(code: number, { x, y }: Vector2): DxfGroup[] {
    return [
        [code, x],
        [code + 10, y],
        [code + 20, 0],
    ]
}

/** LINE start and end. */
function lineGeometry(line: Line): DxfGroup[] {
    return [[100, 'AcDbLine'], ...point(10, line.start), ...point(11, line.end)]
}

/** CIRCLE center and radius, which ARC extends. */
function circleGeometry({
    center,
    radius,
}: Pick<Circle, 'center' | 'radius'>): DxfGroup[] {
    return [[100, 'AcDbCircle'], ...point(10, center), [40, radius]]
}

/** ARC center, radius and degree angles, or undefined when no angles preserve it. */
function arcGeometry(
    arc: Arc,
    tolerance: ModelTolerance,
): DxfGroup[] | undefined {
    const pair = exportArcAngles(arc, tolerance)

    if (pair === undefined) {
        return undefined
    }

    const [from, to] = pair

    return [...circleGeometry(arc), [100, 'AcDbArc'], [50, from], [51, to]]
}

/** LWPOLYLINE vertices with bulges; an open polyline adds its end as a last vertex without a bulge. */
function polylineGeometry(
    polyline: Polyline,
    bulges: readonly BulgeSegment[],
): DxfGroup[] {
    const last = bulges.at(-1)!
    const vertices = polyline.closed
        ? bulges
        : [...bulges, { start: last.end, end: last.end, bulge: 0 }]

    return [
        [100, 'AcDbPolyline'],
        [90, vertices.length],
        [70, polyline.closed ? CLOSED : 0],
        ...vertices.flatMap(({ start, bulge }): DxfGroup[] => [
            [10, start.x],
            [20, start.y],
            ...(bulge === 0 ? [] : [[42, bulge] as const]),
        ]),
    ]
}

/** One record for the whole entity. */
function single(
    entity: Entity,
    record: Omit<EntityRecord, 'entity'>,
): EntityPlan {
    return { records: [{ entity, ...record }] }
}

/** Rejections for the given segments of one entity. */
function rejected(
    entity: Entity,
    failures: readonly { segment?: number; message: string }[],
): EntityPlan {
    return {
        rejections: failures.map((failure) => ({
            entityId: entity.id,
            ...failure,
        })),
    }
}

/** Each segment as its own LINE or ARC entity with the polyline's properties. */
function decompose(
    entity: Entity & { readonly geometry: Polyline },
    tolerance: ModelTolerance,
): EntityPlan {
    const parts = entity.geometry.segments.map((segment) =>
        segment.type === 'line'
            ? { type: 'LINE', geometry: lineGeometry(segment) }
            : { type: 'ARC', geometry: arcGeometry(segment, tolerance) },
    )
    const failures = parts.flatMap(({ geometry }, segment) =>
        geometry === undefined ? [{ segment, message: ARC_MESSAGE }] : [],
    )

    if (failures.length > 0) {
        return rejected(entity, failures)
    }

    return {
        records: parts.map(({ type, geometry }) => ({
            entity,
            type,
            geometry: geometry!,
        })),
        conversion: {
            entityId: entity.id,
            entities: parts.length,
            message: `Polyline written as ${parts.length} separate entities to preserve its geometry.`,
        },
    }
}

/** An LWPOLYLINE, or with the fallback, separate entities when a segment has no exact bulge. */
function planPolyline(
    entity: Entity & { readonly geometry: Polyline },
    options: DxfPlanOptions,
): EntityPlan {
    const { written, failures } = checkPolylineVertices(
        entity.geometry,
        options.modelTolerance,
    )

    if (failures.length === 0) {
        return single(entity, {
            type: 'LWPOLYLINE',
            geometry: polylineGeometry(entity.geometry, written),
        })
    }

    return options.decomposePolylines
        ? decompose(entity, options.modelTolerance)
        : rejected(entity, failures)
}

/** Plans the records for one entity; nothing is flattened or decomposed without the explicit option. */
export function planEntity(
    entity: Entity,
    options: DxfPlanOptions,
): EntityPlan {
    const { geometry } = entity

    switch (geometry.type) {
        case 'line':
            return single(entity, {
                type: 'LINE',
                geometry: lineGeometry(geometry),
            })
        case 'circle':
            return single(entity, {
                type: 'CIRCLE',
                geometry: circleGeometry(geometry),
            })

        case 'arc': {
            const groups = arcGeometry(geometry, options.modelTolerance)

            return groups === undefined
                ? rejected(entity, [{ message: ARC_MESSAGE }])
                : single(entity, { type: 'ARC', geometry: groups })
        }

        case 'polyline':
            return planPolyline({ ...entity, geometry }, options)
    }
}

/** One entity record: handle, owner, common properties, then its geometry. */
export function entityGroups(
    record: EntityRecord,
    place: Placement,
): DxfGroup[] {
    const { entity } = record

    return [
        [0, record.type],
        [5, place.handle],
        [330, place.owner],
        [100, 'AcDbEntity'],
        [8, place.layer],
        [6, LINETYPE_NAMES[entity.linetype]],
        [62, colorCode(entity.color)],
        [370, lineweightCode(entity.lineweight)],
        ...record.geometry,
    ]
}
