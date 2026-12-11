import { describe, expect, it } from 'vitest'
import { type CommandInput } from '../commands/command'
import {
    READ_ONLY_MESSAGE,
    sendInput,
    startCommand,
} from '../commands/command-session'
import { lineCommand } from '../commands/line-command'
import { writeDxf } from '../dxf-io/dxf-writer'
import { createLine } from '../geometry/curve'
import { createEditorSession } from './editor-session'
import { readDrawing } from './open-drawing'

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

describe('reading a picked drawing', () => {
    it('opens a DXF file as a drawing with nothing to undo', async () => {
        const { report, session } = await readDrawing(
            new File([lineDxf()], 'plan.dxf'),
        )
        const { document, undoStack } = session!.history

        expect(report).toMatchObject({
            title: 'Open plan.dxf',
            canOpen: true,
            readOnly: false,
        })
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

    it('opens a file it can only preview as a read-only drawing', async () => {
        const newer = lineDxf().replace('AC1015', 'AC1021')
        const { report, session } = await readDrawing(
            new File([newer], 'new.dxf'),
        )

        expect(report).toMatchObject({ canOpen: true, readOnly: true })
        expect(session!.readOnly).toBe(true)
        expect(session!.history.document.entities).toHaveLength(1)
        expect(startCommand(session!, lineCommand).message).toBe(
            READ_ONLY_MESSAGE,
        )
    })

    it('opens nothing without a drawing, or that makes no sense', async () => {
        const unitless = lineDxf().replace(/ {2}9\n\$INSUNITS\n 70\n\d+\n/, '')
        const preview = await readDrawing(new File([unitless], 'old.dxf'))
        const broken = await readDrawing(new File(['not a DXF'], 'bad.dxf'))

        expect(unitless).not.toBe(lineDxf())
        expect(preview.session).toBeUndefined()
        expect(preview.report).toMatchObject({
            title: "Can't open old.dxf",
            canOpen: false,
        })
        expect(broken.session).toBeUndefined()
        expect(broken.report.canOpen).toBe(false)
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
