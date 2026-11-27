import { writeGroups, type DxfGroup } from './group-writer'
import {
    allocateHandle,
    createHandleState,
    handleSeed,
} from './handle-allocator'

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
    {
        name: 'LAYER',
        subclass: 'AcDbLayerTableRecord',
        rows: [
            [
                [2, '0'],
                [70, 0],
                [62, 7],
                [6, 'Continuous'],
                [370, -3],
            ],
        ],
    },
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

/** Writes an empty R2000 drawing: every required section and table, layer 0, and model and paper space. */
export function writeEmptyDxf(): string {
    const handles = createHandles()
    const tables = TABLES.map((spec) => table(handles, spec))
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
        [8, '0'],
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
