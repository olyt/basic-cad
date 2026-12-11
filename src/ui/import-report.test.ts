import { describe, expect, it } from 'vitest'
import { createEmptyDocument } from '../document/document'
import { createIdState } from '../document/id'
import { type Entity } from '../document/schema'
import { type DxfImportNote } from '../dxf-io/import-note'
import { createCircle, createLine, type Curve } from '../geometry/curve'
import { importReport } from './import-report'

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
        const { title, summary, canOpen, sections } = importReport(
            'plan.dxf',
            editable([LINE, CIRCLE, LINE], []),
        )

        expect(title).toBe('Open plan.dxf')
        expect(summary).toBe('2 lines, 1 circle, 1 layer. Units: inches.')
        expect(canOpen).toBe(true)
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

    it.each([
        ['read-only-preview', "Some of its content isn't supported yet."],
        ['reject', 'It has no drawing basic-cad can read.'],
    ] as const)('refuses a %s with its problems', (decision, reason) => {
        const report = importReport('plan.dxf', {
            decision,
            entities: [],
            notes: [{ kind: 'unsupported', message: 'Unsupported TEXT.' }],
        })

        expect(report).toEqual({
            title: "Can't open plan.dxf",
            summary: `${reason} Your drawing is unchanged.`,
            canOpen: false,
            sections: [
                {
                    kind: 'unsupported',
                    title: 'Problems',
                    lines: ['Unsupported TEXT.'],
                },
            ],
        })
    })
})
