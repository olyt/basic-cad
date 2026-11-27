import { isLayerName, layerNameKey } from '../document/properties'
import { type Layer } from '../document/schema'
import { type LayerId } from '../document/id'
import { writeGroups, type DxfGroup } from './group-writer'
import {
    allocateHandle,
    createHandleState,
    handleSeed,
} from './handle-allocator'

export interface DxfContent {
    readonly layers: readonly Layer[]
    readonly currentLayerId: LayerId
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
const DEFAULT_LINEWEIGHT = -3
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
        [
            370,
            layer.lineweight === 'default'
                ? DEFAULT_LINEWEIGHT
                : layer.lineweight,
        ],
    ]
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

/** Writes an R2000 drawing with every required section and table, the given layers and model and paper space. */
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
        ...section('ENTITIES'),
        ...section('OBJECTS', objects),
        [0, 'EOF'],
    ])
}
