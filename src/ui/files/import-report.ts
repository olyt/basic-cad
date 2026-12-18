import { type DrawingDocument } from '@/document/model/schema'
import { type DxfImportResult } from '@/dxf-io/import/import-drawing'
import { type DxfImportNote } from '@/dxf-io/import/import-note'

type NoteKind = DxfImportNote['kind']
type RefusedDecision = Exclude<DxfImportResult['decision'], 'editable'>

/** The import notes of one kind, one line for each distinct message. */
export interface ReportSection {
    readonly kind: NoteKind
    readonly title: string
    readonly lines: readonly string[]
}

/** What going ahead with a file would bring in, or why it can't; `action` labels the button that goes ahead, and without it the report only closes. */
export interface ImportReport {
    readonly title: string
    readonly summary: string
    readonly action?: string
    readonly sections: readonly ReportSection[]
}

/** A file that can only be previewed: its name, the drawing the preview shows, and the import notes. */
export interface PreviewedFile {
    readonly fileName: string
    readonly document: DrawingDocument
    readonly notes: readonly DxfImportNote[]
}

const SECTIONS: readonly Omit<ReportSection, 'lines'>[] = [
    { kind: 'unsupported', title: 'Problems' },
    { kind: 'converted', title: 'Changed on import' },
    { kind: 'metadata', title: 'Other details' },
]
const CURVE_TYPES = ['line', 'arc', 'circle', 'polyline'] as const
const READ_ONLY_REASON =
    "Some of its content isn't supported yet, so it opens read-only."
const LEFT_OUT = 'Whatever the problems below refer to is left out.'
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
export function reportSections(
    notes: readonly DxfImportNote[],
): ReportSection[] {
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
    const title = `Open ${fileName}`

    if (result.decision === 'editable') {
        const summary = contents(result.document)

        return { title, summary, action: 'Open', sections }
    }

    if (result.document !== undefined) {
        const summary = `${READ_ONLY_REASON} ${contents(result.document)}`

        return { title, summary, action: 'Open read-only', sections }
    }

    return {
        title: `Can't open ${fileName}`,
        summary: REFUSALS[result.decision],
        sections,
    }
}

/** The report on importing what a preview shows as a new drawing: what the drawing gets, and the problems whose content is left out. */
export function newDrawingReport({
    fileName,
    document,
    notes,
}: PreviewedFile): ImportReport {
    return {
        title: `Import ${fileName} as a new drawing`,
        summary: `It gets what the preview shows: ${contents(document)} ${LEFT_OUT}`,
        action: 'Import',
        sections: reportSections(notes),
    }
}
