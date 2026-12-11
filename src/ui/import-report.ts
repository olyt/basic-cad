import { type DrawingDocument } from '../document/schema'
import { type DxfImportResult } from '../dxf-io/import-drawing'
import { type DxfImportNote } from '../dxf-io/import-note'

type NoteKind = DxfImportNote['kind']
type RefusedDecision = Exclude<DxfImportResult['decision'], 'editable'>

/** The import notes of one kind, one line for each distinct message. */
export interface ReportSection {
    readonly kind: NoteKind
    readonly title: string
    readonly lines: readonly string[]
}

/** What opening a file would bring in and whether it opens read-only, or why it can't be opened. */
export interface ImportReport {
    readonly title: string
    readonly summary: string
    readonly canOpen: boolean
    readonly readOnly: boolean
    readonly sections: readonly ReportSection[]
}

const SECTIONS: readonly Omit<ReportSection, 'lines'>[] = [
    { kind: 'unsupported', title: 'Problems' },
    { kind: 'converted', title: 'Changed on import' },
    { kind: 'metadata', title: 'Other details' },
]
const CURVE_TYPES = ['line', 'arc', 'circle', 'polyline'] as const
const READ_ONLY_REASON =
    "Some of its content isn't supported yet, so it opens read-only."
const REFUSALS: Readonly<Record<RefusedDecision, string>> = {
    'read-only-preview':
        "Some of its content isn't supported yet. Your drawing is unchanged.",
    reject: 'It has no drawing basic-cad can read. Your drawing is unchanged.',
}

/** The count with its noun, plural unless there is one. */
function counted(count: number, noun: string): string {
    return count === 1 ? `1 ${noun}` : `${count} ${noun}s`
}

/** What a drawing holds, such as "2 lines, 1 arc, 3 layers. Units: millimeters." */
function contents({ entities, layers, units }: DrawingDocument): string {
    const curves = CURVE_TYPES.map((type) => ({
        type,
        count: entities.filter(({ geometry }) => geometry.type === type).length,
    })).filter(({ count }) => count > 0)
    const counts = [
        ...curves.map(({ type, count }) => counted(count, type)),
        counted(layers.length, 'layer'),
    ]

    return `${counts.join(', ')}. Units: ${units}.`
}

/** The notes with each message, in order of first appearance. */
function byMessage(
    notes: readonly DxfImportNote[],
): ReadonlyMap<string, readonly DxfImportNote[]> {
    const groups = new Map<string, DxfImportNote[]>()

    for (const note of notes) {
        const group = groups.get(note.message)

        if (group === undefined) {
            groups.set(note.message, [note])
        } else {
            group.push(note)
        }
    }

    return groups
}

/** A message with how often it came up and its first line in the file. */
function messageLine(message: string, notes: readonly DxfImportNote[]): string {
    const line = notes.find((note) => note.line !== undefined)?.line
    const details = [
        ...(notes.length > 1 ? [`${notes.length} times`] : []),
        ...(line === undefined ? [] : [`line ${line}`]),
    ]

    return details.length === 0 ? message : `${message} (${details.join(', ')})`
}

/** The report's sections, leaving out empty ones. */
function reportSections(notes: readonly DxfImportNote[]): ReportSection[] {
    return SECTIONS.map((section) => {
        const groups = byMessage(
            notes.filter(({ kind }) => kind === section.kind),
        )
        const lines = [...groups].map(([message, same]) =>
            messageLine(message, same),
        )

        return { ...section, lines }
    }).filter(({ lines }) => lines.length > 0)
}

/** The report on importing a file. */
export function importReport(
    fileName: string,
    result: DxfImportResult,
): ImportReport {
    const sections = reportSections(result.notes)

    const opening = { title: `Open ${fileName}`, canOpen: true, sections }

    if (result.decision === 'editable') {
        return {
            ...opening,
            summary: contents(result.document),
            readOnly: false,
        }
    }

    if (result.document !== undefined) {
        return {
            ...opening,
            summary: `${READ_ONLY_REASON} ${contents(result.document)}`,
            readOnly: true,
        }
    }

    return {
        title: `Can't open ${fileName}`,
        summary: REFUSALS[result.decision],
        canOpen: false,
        readOnly: false,
        sections,
    }
}
