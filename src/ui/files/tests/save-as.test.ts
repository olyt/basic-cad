import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CommandInput } from '@/commands/command'
import { sendInput, startCommand } from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import { getSaveStatus } from '@/document/save-markers'
import { importDxfDrawing } from '@/dxf-io/import-drawing'
import { downloadDxf } from '@/file-io/download'
import { getDxfPicker } from '@/file-io/save-file'
import { createArc } from '@/geometry/curve'
import {
    createEditorSession,
    MODEL_TOLERANCE,
} from '@/ui/editor/editor-session'
import { saveDrawing } from '../save-as'
import { hasUnsavedChanges, startBaseline } from '../unsaved-changes'

vi.mock('@/file-io/download', () => ({ downloadDxf: vi.fn() }))

afterEach(() => {
    vi.clearAllMocks()
    vi.unstubAllGlobals()
})

/** Point input at (x, y). */
function point(x: number, y: number): CommandInput {
    return { kind: 'point', point: { x, y } }
}

/** A new drawing with one line from (0, 0) to (10, 0), and its untouched baseline. */
function drawnLine() {
    const start = createEditorSession('save')
    const baseline = startBaseline(start.history.document)
    const drawn = [
        point(0, 0),
        point(10, 0),
        { kind: 'enter' } as const,
    ].reduce(sendInput, startCommand(start, lineCommand))

    return { document: drawn.history.document, baseline }
}

/** The text handed to the browser in the last download. */
function downloadedText(): string {
    return vi.mocked(downloadDxf).mock.calls.at(-1)![1]
}

describe('Save As by download', () => {
    it('downloads the drawing as DXF that reads back the same, marking it exported but not saved', async () => {
        const { document, baseline } = drawnLine()
        const saved = await saveDrawing({
            document,
            baseline,
            fileName: 'plan.dxf',
        })
        const restored = importDxfDrawing(downloadedText(), {
            fileName: 'plan.dxf',
            namespace: 'read',
            modelTolerance: MODEL_TOLERANCE,
        })
        const markers =
            saved && 'baseline' in saved ? saved.baseline.markers : undefined

        expect(downloadDxf).toHaveBeenCalledTimes(1)
        expect(vi.mocked(downloadDxf).mock.calls[0]![0]).toBe('plan.dxf')
        expect(restored.decision).toBe('editable')
        expect(restored.entities.map(({ value }) => value?.geometry)).toEqual(
            document.entities.map(({ geometry }) => geometry),
        )
        expect(markers).toEqual({
            ...baseline.markers,
            lastExported: document.revision,
        })
        expect(getSaveStatus(document, markers!)).toEqual({
            unsaved: true,
            unexported: false,
        })
        expect(
            hasUnsavedChanges(document, {
                ...baseline,
                markers: markers!,
            }),
        ).toBe(true)
    })

    it('names a drawing with no file untitled', async () => {
        await saveDrawing(drawnLine())

        expect(vi.mocked(downloadDxf).mock.calls[0]![0]).toBe('untitled.dxf')
    })

    it.each([
        ['', 'untitled.dxf'],
        ['   ', 'untitled.dxf'],
        ['Floor 1.DxF', 'Floor 1.DxF'],
        ['plan', 'plan.dxf'],
        ['plan.v2.txt', 'plan.v2.dxf'],
        ['plan.dxf.bak', 'plan.dxf'],
        ['.draft', '.draft.dxf'],
    ])('downloads and records "%s" as "%s"', async (fileName, expected) => {
        const saved = await saveDrawing({ ...drawnLine(), fileName })

        expect(downloadDxf).toHaveBeenCalledWith(expected, expect.any(String))
        expect(saved).toMatchObject({ baseline: { downloadedAs: expected } })
    })

    it('reports a failed browser handoff without advancing either marker', async () => {
        const { document, baseline } = drawnLine()

        vi.mocked(downloadDxf).mockImplementationOnce(() => {
            throw new Error('Download unavailable')
        })

        const result = await saveDrawing({
            document,
            baseline,
            fileName: 'plan',
        })

        expect(result).not.toHaveProperty('baseline')
        expect(result).toMatchObject({
            report: {
                title: "Can't save plan.dxf",
                summary: 'Nothing was downloaded.',
                sections: [{ lines: ['Error: Download unavailable'] }],
            },
        })
        expect(getSaveStatus(document, baseline.markers)).toEqual({
            unsaved: true,
            unexported: true,
        })
    })

    it('downloads nothing, and says why, when the drawing can’t be written exactly', async () => {
        const { document, baseline } = drawnLine()
        const arc = createArc({
            center: { x: 0, y: 0 },
            radius: 1e12,
            startAngle: 1.718,
            sweep: 1.1,
        })
        const entity = { ...document.entities[0]!, geometry: arc }
        const saved = await saveDrawing({
            document: { ...document, entities: [entity, entity] },
            baseline,
        })

        expect(downloadDxf).not.toHaveBeenCalled()
        expect(saved).toEqual({
            report: {
                title: "Can't save untitled.dxf",
                summary: 'Nothing was downloaded.',
                sections: [
                    {
                        kind: 'unsupported',
                        title: 'Problems',
                        lines: [
                            'ARC angles cannot preserve the geometry within model tolerance. (2 times)',
                        ],
                    },
                ],
            },
        })
    })

    it('reports a drawing the writer refuses outright', async () => {
        const { document, baseline } = drawnLine()
        const saved = await saveDrawing({
            document: { ...document, layers: [] },
            baseline,
        })

        expect(downloadDxf).not.toHaveBeenCalled()
        expect(saved).toMatchObject({
            report: { sections: [{ lines: [expect.stringMatching(/Error/)] }] },
        })
    })

    it('leaves the selected file alone if the DXF writer refuses the drawing', async () => {
        const { document, baseline } = drawnLine()
        const file = { name: 'floor.dxf', createWritable: vi.fn() }

        vi.stubGlobal('showSaveFilePicker', async () => file)

        const result = await saveDrawing({
            document: { ...document, layers: [] },
            baseline,
            destination: getDxfPicker(),
        })

        expect(result).toHaveProperty('report')
        expect(file.createWritable).not.toHaveBeenCalled()
        expect(downloadDxf).not.toHaveBeenCalled()
    })
})
