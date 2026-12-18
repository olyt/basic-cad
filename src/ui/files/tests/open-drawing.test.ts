import { describe, expect, it } from 'vitest'
import { type CommandInput } from '@/commands/command'
import {
    READ_ONLY_MESSAGE,
    sendInput,
    startCommand,
} from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import { writeDxf } from '@/dxf-io/writer/dxf-writer'
import { createLine } from '@/geometry/curves/curve'
import { createEditorSession } from '@/ui/editor/editor-session'
import { readDrawing } from '../open-drawing'

/** The inputs that draw a line from (x, 0) to (x, 5) and end LINE. */
function lineInputs(x: number): CommandInput[] {
    return [
        { kind: 'point', point: { x, y: 0 } },
        { kind: 'point', point: { x, y: 5 } },
        { kind: 'enter' },
    ]
}

/** The text of a DXF file holding one line. */
function lineDxf(): string {
    const { document } = lineInputs(3).reduce(
        sendInput,
        startCommand(createEditorSession('source'), lineCommand),
    ).history
    const written = writeDxf({
        ...document,
        currentLayerId: document.defaults.layerId,
    })

    if (written.kind === 'rejected') {
        throw new Error('The line could not be written.')
    }

    return written.text
}

/** A DXF file holding one line, in a version the importer only previews. */
function newerFile(): File {
    return new File([lineDxf().replace('AC1015', 'AC1021')], 'new.dxf')
}

describe('reading a picked drawing', () => {
    it('opens a DXF file as a drawing with nothing to undo, saving under its name', async () => {
        const { report, session, fileName } = await readDrawing(
            new File([lineDxf()], 'plan.dxf'),
        )
        const { document, undoStack } = session!.history

        expect(report).toMatchObject({ title: 'Open plan.dxf', action: 'Open' })
        expect(fileName).toBe('plan.dxf')
        expect(session!.readOnly).toBe(false)
        expect(document.entities.map(({ geometry }) => geometry)).toEqual([
            createLine({ x: 3, y: 0 }, { x: 3, y: 5 }),
        ])
        expect(document).toMatchObject({
            units: 'millimeters',
            modelTolerance: { distance: 1e-6 },
            sources: [{ fileName: 'plan.dxf' }],
        })
        expect(undoStack).toEqual([])
        expect(session!.active).toBeUndefined()
    })

    it('gives lines drawn in an opened file IDs of their own', async () => {
        const { session } = await readDrawing(new File([lineDxf()], 'plan.dxf'))
        const drawn = [10, 11, 12, 13, 14].reduce(
            (current, x) =>
                lineInputs(x).reduce(
                    sendInput,
                    startCommand(current, lineCommand),
                ),
            session!,
        )
        const ids = drawn.history.document.entities.map(({ id }) => id)

        expect(drawn.message).toBeUndefined()
        expect(new Set(ids).size).toBe(6)
    })

    it('opens the same file as a different drawing each time', async () => {
        const file = new File([lineDxf()], 'plan.dxf')
        const first = await readDrawing(file)
        const second = await readDrawing(file)

        expect(first.session!.history.document.id).not.toBe(
            second.session!.history.document.id,
        )
    })

    it('opens a file it can only preview as a read-only drawing, with a notice', async () => {
        const picked = await readDrawing(newerFile())
        const { report, session, notice } = picked

        expect(report.action).toBe('Open read-only')
        expect(picked.fileName).toBeUndefined()
        expect(session!.readOnly).toBe(true)
        expect(session!.history.document.entities).toHaveLength(1)
        expect(startCommand(session!, lineCommand).message).toBe(
            READ_ONLY_MESSAGE,
        )
        expect(notice).toMatchObject({
            message:
                "Read-only preview. Content basic-cad doesn't support isn't shown, and nothing can be edited.",
            button: 'Import as new drawing',
        })
    })

    it('imports what a preview shows as a new, editable drawing that keeps the report', async () => {
        const preview = await readDrawing(newerFile())
        const shown = preview.session!.history.document
        const { report, session, notice, fileName } = preview.notice!.opens
        const { document } = session!.history
        const drawn = lineInputs(9).reduce(
            sendInput,
            startCommand(session!, lineCommand),
        )

        expect(report).toMatchObject({
            title: 'Import new.dxf as a new drawing',
            action: 'Import',
        })
        expect(session!.readOnly).toBe(false)
        expect(session!.history.undoStack).toEqual([])
        expect(fileName).toBeUndefined()
        expect(document.id).not.toBe(shown.id)
        expect(document.entities).toEqual(shown.entities)
        expect(document.layers).toEqual(shown.layers)
        expect(drawn.history.document.entities).toHaveLength(2)
        expect(drawn.message).toBeUndefined()
        expect(notice).toMatchObject({
            message:
                "Untitled drawing imported from new.dxf. Content basic-cad doesn't support was left out.",
            button: 'Import report',
            opens: { report: { ...report, action: undefined } },
        })
        expect(notice!.opens.session).toBeUndefined()
    })

    it('opens nothing without a drawing, or that makes no sense', async () => {
        const unitless = lineDxf().replace(/ {2}9\n\$INSUNITS\n 70\n\d+\n/, '')
        const preview = await readDrawing(new File([unitless], 'old.dxf'))
        const broken = await readDrawing(new File(['not a DXF'], 'bad.dxf'))

        expect(unitless).not.toBe(lineDxf())
        expect(preview.session).toBeUndefined()
        expect(preview.report.title).toBe("Can't open old.dxf")
        expect(preview.report.action).toBeUndefined()
        expect(broken.session).toBeUndefined()
        expect(broken.report.action).toBeUndefined()
        expect(broken.report.sections).toHaveLength(1)
    })

    it('reports a file the browser can’t read', async () => {
        const file = new File([], 'gone.dxf')

        file.arrayBuffer = () => Promise.reject(new Error('File is gone.'))

        const { report, session } = await readDrawing(file)

        expect(session).toBeUndefined()
        expect(report).toMatchObject({
            title: "Can't open gone.dxf",
            sections: [{ lines: ['Error: File is gone.'] }],
        })
    })
})
