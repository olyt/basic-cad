import { type DxfHeader } from './header'
import { type DxfImportNote } from '../import/import-note'
import { records } from '../raw/inventory'
import { type DxfToken } from '../raw/tokenize'

type Values = readonly DxfToken[]
type Scalar = DxfToken['value']

// Known R2000 settings from the independently authored fixture profiles. An unfamiliar value is a loss.
const SCALAR_DEFAULTS: readonly (readonly [
    string,
    number,
    readonly Scalar[],
])[] = [
    ['$ACADMAINTVER $SURFTAB1 $SURFTAB2 $SURFTYPE $SURFU $SURFV', 70, [6]],
    ['$ANGBASE', 50, [0]],
    [
        '$ANGDIR $AUNITS $CMLJUST $DIMALT $DIMALTTZ $DIMALTZ $DIMAUNIT $DIMAZIN $DIMCLRD $DIMCLRE $DIMCLRT $DIMFRAC $DIMJUST $DIMLIM $DIMSAH $DIMSD1 $DIMSD2 $DIMSE1 $DIMSE2 $DIMSOXD $DIMTIH $DIMTIX $DIMTMOVE $DIMTOH $DIMTOL $DIMTOLJ $DIMUPT $DISPSILH $LIMCHECK $ORTHOMODE $PLIMCHECK $PLINEGEN $PUCSORTHOVIEW $QTEXTMODE $SKPOLY $SNAPSTYLE $SPLFRAME $UCSORTHOVIEW $UNITMODE $USERI1 $USERI2 $USERI3 $USERI4 $USERI5',
        70,
        [0],
    ],
    ['$ATTMODE $MIRRTEXT', 70, [0, 1]],
    ['$AUPREC $DIMALTU $DIMLUNIT $DIMTDEC $LUNITS', 70, [2]],
    ['$CECOLOR', 62, [256]],
    ['$CELTSCALE $DIMLFAC $DIMSCALE $DIMTFAC $LTSCALE $SKETCHINC', 40, [1]],
    ['$CELTYPE', 6, ['BYLAYER', 'ByLayer']],
    ['$CELWEIGHT', 370, [-1]],
    ['$CEPSNTYPE', 380, [0]],
    [
        '$CHAMFERA $CHAMFERB $CHAMFERC $CHAMFERD $DIMALTRND $DIMDLE $DIMRND $DIMTM $DIMTP $DIMTSZ $DIMTVP $ELEVATION $PELEVATION $PLINEWID $THICKNESS $USERR1 $USERR2 $USERR3 $USERR4 $USERR5',
        40,
        [0],
    ],
    ['$CMLSCALE', 40, [20]],
    ['$CMLSTYLE', 2, ['Standard']],
    ['$DIMADEC', 70, [0, 2]],
    ['$DIMALTD $DIMALTTD $DIMATFIT $SHADEDGE', 70, [3]],
    ['$DIMALTF', 40, [0.03937, 0.03937007874]],
    [
        '$DIMAPOST $DIMBLK $DIMBLK1 $DIMBLK2 $DIMPOST $HYPERLINKBASE $STYLESHEET',
        1,
        [''],
    ],
    [
        '$DIMASO $DIMSHO $DIMTAD $DIMTOFL $FILLMODE $GRIDMODE $PROXYGRAPHICS $PSLTSCALE $REGENMODE $TILEMODE $USRTIMER $VISRETAIN $WORLDVIEW',
        70,
        [1],
    ],
    ['$DIMASZ $DIMCEN $DIMTXT $TEXTSIZE', 40, [2.5]],
    ['$DIMDEC', 70, [2, 4]],
    ['$DIMDLI', 40, [3.75]],
    ['$DIMDSEP', 70, [0, 44]],
    ['$DIMEXE', 40, [1.25]],
    ['$DIMEXO $DIMGAP', 40, [0.625]],
    ['$DIMLDRBLK', 1, ['', 'STANDARD']],
    ['$DIMLWD $DIMLWE', 70, [-2]],
    ['$DIMSTYLE', 2, ['ISO-25', 'STANDARD']],
    ['$DIMTXSTY', 7, ['Standard', 'standard']],
    ['$DIMTZIN $SPLINESEGS', 70, [8]],
    ['$DIMZIN', 70, [1, 8]],
    ['$ENDCAPS $JOINSTYLE', 280, [0]],
    ['$EXTNAMES $PSTYLEMODE $XEDIT', 290, [1]],
    ['$FILLETRAD', 40, [0, 10]],
    ['$LUPREC', 70, [4]],
    ['$LWDISPLAY $OLESTARTUP', 290, [0]],
    ['$MAXACTVP', 70, [64]],
    ['$MENU', 1, ['.']],
    ['$PDMODE', 70, [0, 96]],
    ['$PDSIZE', 40, [-2, 0]],
    ['$PSVPSCALE', 40, [0, 1]],
    [
        '$PUCSBASE $PUCSNAME $PUCSORTHOREF $UCSBASE $UCSNAME $UCSORTHOREF',
        2,
        [''],
    ],
    ['$SHADEDIF', 70, [70]],
    ['$SPLINETYPE', 70, [2, 6]],
    ['$TEXTSTYLE', 7, ['STANDARD', 'Standard']],
    ['$TRACEWID', 40, [1, 15.68]],
    ['$TREEDEPTH', 70, [3020]],
]
const VECTOR_DEFAULTS: readonly (readonly [
    string,
    readonly (readonly number[])[],
])[] = [
    ['$GRIDUNIT $LIMMIN $PLIMMIN', [[0, 0]]],
    [
        '$INSBASE $PINSBASE $PUCSORG $PUCSORGBACK $PUCSORGBOTTOM $PUCSORGFRONT $PUCSORGLEFT $PUCSORGRIGHT $PUCSORGTOP $UCSORG $UCSORGBACK $UCSORGBOTTOM $UCSORGFRONT $UCSORGLEFT $UCSORGRIGHT $UCSORGTOP',
        [[0, 0, 0]],
    ],
    ['$LIMMAX', [[420, 297]]],
    [
        '$PLIMMAX',
        [
            [8.267716535433072, 11.69291338582677],
            [210, 297],
            [420, 297],
        ],
    ],
    ['$PUCSXDIR $UCSXDIR', [[1, 0, 0]]],
    ['$PUCSYDIR $UCSYDIR', [[0, 1, 0]]],
]
const SELECTED = new Set([
    '$ACADVER',
    '$INSUNITS',
    '$MEASUREMENT',
    '$CLAYER',
    '$DWGCODEPAGE',
])
const metadata = new Map<string, (groups: Values) => boolean>()

function allow(names: string, accepts: (groups: Values) => boolean): void {
    for (const name of names.split(' ')) {
        metadata.set(name, accepts)
    }
}

for (const [names, code, allowed] of SCALAR_DEFAULTS) {
    allow(
        names,
        (groups) =>
            groups.length === 1 &&
            groups[0]!.code === code &&
            allowed.includes(groups[0]!.value),
    )
}

for (const [names, vectors] of VECTOR_DEFAULTS) {
    allow(names, (groups) =>
        vectors.some(
            (vector) =>
                vector.length === groups.length &&
                vector.every(
                    (value, i) =>
                        groups[i]!.code === 10 * (i + 1) &&
                        groups[i]!.value === value,
                ),
        ),
    )
}

// Bounds, timestamps and file identifiers are source metadata regenerated during export.
allow(
    '$EXTMIN $EXTMAX $PEXTMIN $PEXTMAX',
    (groups) =>
        groups.length === 3 &&
        groups.every(({ code }, i) => code === (i + 1) * 10),
)
allow(
    '$TDCREATE $TDUCREATE $TDUPDATE $TDUUPDATE $TDINDWG $TDUSRTIMER',
    (groups) => groups.length === 1 && groups[0]!.code === 40,
)
allow(
    '$FINGERPRINTGUID $VERSIONGUID',
    (groups) => groups.length === 1 && groups[0]!.code === 2,
)
allow('$HANDSEED', (groups) => groups.length === 1 && groups[0]!.code === 5)

function headerValues(tokens: Values): Values {
    for (const record of records(tokens)) {
        if (record.type === 'SECTION' && record.tokens[0]?.value === 'HEADER') {
            return record.tokens.slice(1)
        }
    }

    return []
}

function* variables(tokens: Values) {
    let variable: DxfToken | undefined
    let values: DxfToken[] = []

    for (const token of headerValues(tokens)) {
        if (token.code === 9) {
            if (variable) {
                yield { variable, values }
            }

            variable = token
            values = []
        } else if (variable === undefined) {
            yield { variable: token, values: [] }
        } else {
            values.push(token)
        }
    }

    if (variable) {
        yield { variable, values }
    }
}

function settingNotes(tokens: Values): DxfImportNote[] {
    const notes: DxfImportNote[] = []
    const seen = new Set<string>()
    const ordinary: string[] = []

    for (const { variable, values } of variables(tokens)) {
        const name = String(variable.value)

        if (variable.code === 9 && SELECTED.has(name)) {
            continue
        }

        if (!seen.has(name) && metadata.get(name)?.(values)) {
            ordinary.push(name)
        } else {
            notes.push({
                kind: 'unsupported',
                recordType: 'HEADER',
                code: 9,
                line: variable.line,
                message: `Unqualified or repeated header setting ${name}.`,
            })
        }

        seen.add(name)
    }

    if (ordinary.length) {
        notes.push({
            kind: 'metadata',
            recordType: 'HEADER',
            message: `Source settings outside the editable document: ${ordinary.join(', ')}.`,
        })
    }

    return notes
}

export function qualifyDxfHeader(
    tokens: Values,
    header: DxfHeader,
): DxfImportNote[] {
    const notes = settingNotes(tokens)

    if (header.sourceVersion !== 'AC1015') {
        notes.push({
            kind: 'unsupported',
            recordType: 'HEADER',
            code: 1,
            message: `Editable import requires AC1015 (R2000). Source version: ${header.sourceVersion ?? 'missing'}.`,
        })
    }

    if (
        header.codepage !== undefined &&
        header.codepage.toUpperCase() !== 'ANSI_1252'
    ) {
        notes.push({
            kind: 'unsupported',
            recordType: 'HEADER',
            code: 3,
            message: `Unqualified source codepage ${header.codepage}.`,
        })
    }

    return notes
}
