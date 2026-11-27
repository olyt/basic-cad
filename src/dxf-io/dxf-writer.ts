import { type Arc } from '../geometry/curve'
import { type Vector2 } from '../geometry/vector'
import { type LayerId } from '../document/id'
import {
    isLayerName,
    layerNameKey,
    type EntityColor,
    type EntityLineweight,
    type Linetype,
    type LineweightMode,
} from '../document/properties'
import { type Entity, type Layer } from '../document/schema'
import { writeGroups, type DxfGroup } from './group-writer'
import {
    allocateHandle,
    createHandleState,
    handleSeed,
} from './handle-allocator'
import { arcAnglesFromDegrees, type DxfPrimitive } from './primitives'

export type PrimitiveEntity = Entity & { readonly geometry: DxfPrimitive }

export interface DxfContent {
    readonly layers: readonly Layer[]
    readonly currentLayerId: LayerId
    readonly entities: readonly PrimitiveEntity[]
}

interface Placement {
    readonly handle: string
    readonly owner: string
    readonly layer: string
}

interface Handles {
    readonly next: () => string
    readonly seed: () => string
}

interface TableSpec {
    readonly name: string
    readonly subclass: string
    readonly rows: readonly (readonly DxfGroup[])[]
}

const NO_OWNER = '0'
const FROZEN = 1
const LOCKED = 4
const BY_LAYER_COLOR = 256
const DEGREES_PER_RADIAN = 180 / Math.PI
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
const SPACES = ['*Model_Space', '*Paper_Space']
const LINETYPE: readonly DxfGroup[] = [
    [70, 0],
    [3, ''],
    [72, 65],
    [73, 0],
    [40, 0],
]
// The required R2000 tables in AutoCAD's order, each with its minimal standard entries.
const TABLES: readonly TableSpec[] = [
    { name: 'VPORT', subclass: 'AcDbViewportTableRecord', rows: [] },
    {
        name: 'LTYPE',
        subclass: 'AcDbLinetypeTableRecord',
        rows: ['ByBlock', 'ByLayer', 'Continuous'].map((name) => [
            [2, name],
            ...LINETYPE,
        ]),
    },
    // Rows come from the drawing's layers.
    { name: 'LAYER', subclass: 'AcDbLayerTableRecord', rows: [] },
    {
        name: 'STYLE',
        subclass: 'AcDbTextStyleTableRecord',
        rows: [
            [
                [2, 'Standard'],
                [70, 0],
                [40, 0],
                [41, 1],
                [50, 0],
                [71, 0],
                [42, 2.5],
                [3, 'txt'],
                [4, ''],
            ],
        ],
    },
    { name: 'VIEW', subclass: 'AcDbViewTableRecord', rows: [] },
    { name: 'UCS', subclass: 'AcDbUCSTableRecord', rows: [] },
    {
        name: 'APPID',
        subclass: 'AcDbRegAppTableRecord',
        rows: [
            [
                [2, 'ACAD'],
                [70, 0],
            ],
        ],
    },
    {
        name: 'DIMSTYLE',
        subclass: 'AcDbDimStyleTableRecord',
        rows: [
            [
                [2, 'Standard'],
                [70, 0],
            ],
        ],
    },
    {
        name: 'BLOCK_RECORD',
        subclass: 'AcDbBlockTableRecord',
        rows: SPACES.map((name) => [[2, name]]),
    },
]

/** Hands out handles in writing order; the seed is the next unused one. */
function createHandles(): Handles {
    let state = createHandleState()

    return {
        next: () => {
            const allocated = allocateHandle(state)

            state = allocated.nextState

            return allocated.handle
        },
        seed: () => handleSeed(state),
    }
}

/** Writes a layer's name, flags, signed color, Continuous linetype and lineweight. */
function layerRow(layer: Layer): DxfGroup[] {
    const flags = (layer.frozen ? FROZEN : 0) | (layer.locked ? LOCKED : 0)

    return [
        [2, layer.name],
        [70, flags],
        // A negative color turns the layer off.
        [62, layer.visible ? layer.color : -layer.color],
        [6, 'Continuous'],
        [370, lineweightCode(layer.lineweight)],
    ]
}

/** Lineweight in hundredths of a millimeter, or the code of an inherited or default mode. */
function lineweightCode(lineweight: EntityLineweight): number {
    return typeof lineweight === 'number'
        ? lineweight
        : LINEWEIGHT_CODES[lineweight]
}

/** ACI color, with 256 for BYLAYER. */
function colorCode(color: EntityColor): number {
    return color === 'by-layer' ? BY_LAYER_COLOR : color
}

/** Converts radians to degrees in [0, 360]; a tiny negative angle can round up to 360. */
function degreesOf(radians: number): number {
    const remainder = (radians * DEGREES_PER_RADIAN) % 360

    return remainder < 0 ? remainder + 360 : remainder
}

/** DXF arcs run counterclockwise from group 50 to 51, so a clockwise arc runs from its end to its start. */
function arcDegrees(id: string, { startAngle, sweep }: Arc): number[] {
    const clockwise = sweep < 0
    const from = clockwise ? startAngle + sweep : startAngle
    const to = clockwise ? startAngle : startAngle + sweep
    const degrees = [degreesOf(from), degreesOf(to)] as const

    // The reader would turn these degrees into a zero or full turn, losing the arc.
    if (arcAnglesFromDegrees(...degrees) === undefined) {
        throw new RangeError(
            `Arc ${id} cannot be written in degrees without becoming a zero or full turn.`,
        )
    }

    return [...degrees]
}

/** X, Y and a zero Z under one point code. */
function point(code: number, { x, y }: Vector2): DxfGroup[] {
    return [
        [code, x],
        [code + 10, y],
        [code + 20, 0],
    ]
}

/** The subclass groups holding an entity's geometry; extrusion stays the default +Z. */
function geometryGroups(entity: PrimitiveEntity): DxfGroup[] {
    const { geometry } = entity

    switch (geometry.type) {
        case 'line':
            return [
                [100, 'AcDbLine'],
                ...point(10, geometry.start),
                ...point(11, geometry.end),
            ]
        case 'circle':
            return [
                [100, 'AcDbCircle'],
                ...point(10, geometry.center),
                [40, geometry.radius],
            ]

        case 'arc': {
            const [start, end] = arcDegrees(entity.id, geometry)

            return [
                [100, 'AcDbCircle'],
                ...point(10, geometry.center),
                [40, geometry.radius],
                [100, 'AcDbArc'],
                [50, start!],
                [51, end!],
            ]
        }

        default: {
            const unsupported: never = geometry

            throw new RangeError(
                `Cannot write ${String((unsupported as { type?: unknown }).type)} geometry yet.`,
            )
        }
    }
}

/** Writes one model-space entity with its common properties. */
function entityRecord(entity: PrimitiveEntity, place: Placement): DxfGroup[] {
    return [
        [0, entity.geometry.type.toUpperCase()],
        [5, place.handle],
        [330, place.owner],
        [100, 'AcDbEntity'],
        [8, place.layer],
        [6, LINETYPE_NAMES[entity.linetype]],
        [62, colorCode(entity.color)],
        [370, lineweightCode(entity.lineweight)],
        ...geometryGroups(entity),
    ]
}

/** Writes the entities in order, each owned by model space. */
function entities(handles: Handles, content: DxfContent & { owner: string }) {
    const names = new Map(content.layers.map(({ id, name }) => [id, name]))

    return content.entities.flatMap((entity) => {
        const layer = names.get(entity.layerId)

        if (layer === undefined) {
            throw new RangeError(
                `Entity ${entity.id} is on a layer that is not in the drawing.`,
            )
        }

        return entityRecord(entity, {
            handle: handles.next(),
            owner: content.owner,
            layer,
        })
    })
}

/** Returns the current layer, rejecting layers that cannot form a valid drawing. */
function currentLayer({ layers, currentLayerId }: DxfContent): Layer {
    const keys = new Set(layers.map(({ name }) => layerNameKey(name)))
    const current = layers.find(({ id }) => id === currentLayerId)

    if (!layers.every(({ name }) => isLayerName(name))) {
        throw new RangeError('Every layer needs a valid name.')
    }

    if (keys.size !== layers.length) {
        throw new RangeError('Layer names must be unique.')
    }

    if (!layers.some(({ name }) => name === '0')) {
        throw new RangeError('A drawing needs layer 0.')
    }

    if (current === undefined) {
        throw new RangeError('The current layer must be one of the layers.')
    }

    if (current.frozen) {
        throw new RangeError('The current layer cannot be frozen.')
    }

    return current
}

/** Wraps groups in a SECTION/ENDSEC pair. */
function section(name: string, groups: readonly DxfGroup[] = []): DxfGroup[] {
    return [[0, 'SECTION'], [2, name], ...groups, [0, 'ENDSEC']]
}

/** Writes one table with its rows owned by the table head; returns the row handles too. */
function table(handles: Handles, spec: TableSpec) {
    const { name, subclass, rows } = spec
    const owner = handles.next()
    // DIMSTYLE rows keep their handle in group 105.
    const identity = name === 'DIMSTYLE' ? 105 : 5
    const head: DxfGroup[] = [
        [0, 'TABLE'],
        [2, name],
        [5, owner],
        [330, NO_OWNER],
        [100, 'AcDbSymbolTable'],
        [70, rows.length],
        ...(name === 'DIMSTYLE' ? [[100, 'AcDbDimStyleTable'] as const] : []),
    ]
    const entries = rows.map((groups) => ({ handle: handles.next(), groups }))
    const body = entries.flatMap(({ handle, groups }): DxfGroup[] => [
        [0, name],
        [identity, handle],
        [330, owner],
        [100, 'AcDbSymbolTableRecord'],
        [100, subclass],
        ...groups,
    ])

    return {
        name,
        groups: [...head, ...body, [0, 'ENDTAB'] as const],
        handles: entries.map(({ handle }) => handle),
    }
}

/** Writes an empty block definition owned by its block record. */
function block(handles: Handles, [name, owner]: readonly [string, string]) {
    const begin: DxfGroup[] = [
        [0, 'BLOCK'],
        [5, handles.next()],
        [330, owner],
        [100, 'AcDbEntity'],
        [8, '0'],
        [100, 'AcDbBlockBegin'],
        [2, name],
        [70, 0],
        [10, 0],
        [20, 0],
        [30, 0],
        [3, name],
        [1, ''],
    ]
    const end: DxfGroup[] = [
        [0, 'ENDBLK'],
        [5, handles.next()],
        [330, owner],
        [100, 'AcDbEntity'],
        [8, '0'],
        [100, 'AcDbBlockEnd'],
    ]

    return [...begin, ...end]
}

/** Writes the root dictionary and its empty ACAD_GROUP dictionary. */
function dictionaries(handles: Handles): DxfGroup[] {
    const root = handles.next()
    const groups = handles.next()

    return [
        [0, 'DICTIONARY'],
        [5, root],
        [330, NO_OWNER],
        [100, 'AcDbDictionary'],
        [281, 1],
        [3, 'ACAD_GROUP'],
        [350, groups],
        [0, 'DICTIONARY'],
        [5, groups],
        [330, root],
        [100, 'AcDbDictionary'],
        [281, 1],
    ]
}

/** Writes an R2000 drawing: every required section and table, the layers, and LINE, CIRCLE and ARC entities. */
export function writeDxf(content: DxfContent): string {
    const current = currentLayer(content)
    const handles = createHandles()
    const rows = content.layers.map(layerRow)
    const tables = TABLES.map((spec) =>
        table(handles, spec.name === 'LAYER' ? { ...spec, rows } : spec),
    )
    const records = tables.find(({ name }) => name === 'BLOCK_RECORD')!.handles
    const blocks = SPACES.flatMap((name, index) =>
        block(handles, [name, records[index]!]),
    )
    const model = entities(handles, { ...content, owner: records[0]! })
    const objects = dictionaries(handles)
    const header: DxfGroup[] = [
        [9, '$ACADVER'],
        [1, 'AC1015'],
        [9, '$DWGCODEPAGE'],
        [3, 'ANSI_1252'],
        [9, '$HANDSEED'],
        [5, handles.seed()],
        [9, '$CLAYER'],
        [8, current.name],
    ]

    return writeGroups([
        ...section('HEADER', header),
        ...section('CLASSES'),
        ...section(
            'TABLES',
            tables.flatMap(({ groups }) => groups),
        ),
        ...section('BLOCKS', blocks),
        ...section('ENTITIES', model),
        ...section('OBJECTS', objects),
        [0, 'EOF'],
    ])
}
