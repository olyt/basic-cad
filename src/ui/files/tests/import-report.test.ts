import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '@/document/model/document'
import { createIdState } from '@/document/model/id'
import { type Entity } from '@/document/model/schema'
import { type DxfImportNote } from '@/dxf-io/import/import-note'
import { createCircle, createLine, type Curve } from '@/geometry/curves/curve'
import { importReport, newDrawingReport } from '../import-report'

const { document: empty, nextIdState: idState } = createEmptyDocument(
    createIdState('report', 0),
    { units: 'inches', modelTolerance: { distance: 1e-6 } },
)
const LINE = createLine({ x: 0, y: 0 }, { x: 1, y: 0 })
const CIRCLE = createCircle({ x: 0, y: 0 }, 1)

/** An editable import of a drawing with these curves and notes. */
function editable(curves: readonly Curve[], notes: readonly DxfImportNote[]) {
    const entities = curves.map((geometry, index): Entity => ({
        ...empty.defaults,
        id: `entity:report:${index}` as Entity['id'],
        geometry,
    }))
    const document = { ...empty, entities }

    return {
        decision: 'editable',
        document,
        idState,
        entities: [],
        notes,
    } as const
}

describe('import report', () => {
    it('says what an editable file holds and offers to open it', () => {
        const { title, summary, action, sections } = importReport(
            'plan.dxf',
            editable([LINE, CIRCLE, LINE], []),
        )

        expect(title).toBe('Open plan.dxf')
        expect(summary).toBe('2 lines, 1 circle, 1 layer. Units: inches.')
        expect(action).toBe('Open')
        expect(sections).toEqual([])
    })

    it('lists conversions before details, each message once with its count and first line', () => {
        const note = { kind: 'metadata', message: 'No owner.' } as const
        const { sections } = importReport(
            'plan.dxf',
            editable(
                [],
                [
                    { ...note, line: 12 },
                    { kind: 'converted', message: 'Frozen layer.', line: 40 },
                    { ...note, line: 30 },
                    { kind: 'metadata', message: 'Settings.' },
                ],
            ),
        )

        expect(sections).toEqual([
            {
                kind: 'converted',
                title: 'Changed on import',
                lines: ['Frozen layer. (line 40)'],
            },
            {
                kind: 'metadata',
                title: 'Other details',
                lines: ['No owner. (2 times, line 12)', 'Settings.'],
            },
        ])
    })

    it('offers a preview to open read-only, with its problems', () => {
        const { document } = editable([LINE], [])
        const report = importReport('plan.dxf', {
            decision: 'read-only-preview',
            document,
            entities: [],
            notes: [{ kind: 'unsupported', message: 'Unsupported TEXT.' }],
        })

        expect(report).toEqual({
            title: 'Open plan.dxf',
            summary:
                "Some of its content isn't supported yet, so it opens read-only. 1 line, 1 layer. Units: inches.",
            action: 'Open read-only',
            sections: [
                {
                    kind: 'unsupported',
                    title: 'Problems',
                    lines: ['Unsupported TEXT.'],
                },
            ],
        })
    })

    it.each([
        ['read-only-preview', "Some of its content isn't supported yet."],
        ['reject', 'It has no drawing basic-cad can read.'],
    ] as const)(
        'refuses a %s with no drawing, with its problems',
        (decision, reason) => {
            const report = importReport('plan.dxf', {
                decision,
                entities: [],
                notes: [{ kind: 'unsupported', message: 'Unsupported TEXT.' }],
            })

            expect(report).toEqual({
                title: "Can't open plan.dxf",
                summary: `${reason} Your drawing is unchanged.`,
                sections: [
                    {
                        kind: 'unsupported',
                        title: 'Problems',
                        lines: ['Unsupported TEXT.'],
                    },
                ],
            })
        },
    )

    it('offers to import what a preview shows as a new drawing, listing what is left out', () => {
        const { document } = editable([LINE, CIRCLE], [])
        const report = newDrawingReport({
            fileName: 'plan.dxf',
            document,
            notes: [
                { kind: 'unsupported', message: 'Unsupported TEXT.' },
                { kind: 'metadata', message: 'Settings.' },
            ],
        })

        expect(report).toEqual({
            title: 'Import plan.dxf as a new drawing',
            summary:
                'It gets what the preview shows: 1 line, 1 circle, 1 layer. Units: inches. Whatever the problems below refer to is left out.',
            action: 'Import',
            sections: [
                {
                    kind: 'unsupported',
                    title: 'Problems',
                    lines: ['Unsupported TEXT.'],
                },
                {
                    kind: 'metadata',
                    title: 'Other details',
                    lines: ['Settings.'],
                },
            ],
        })
    })
})
