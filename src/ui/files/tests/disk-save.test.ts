import { shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    sendInput,
    startCommand,
    undoSession,
} from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import { getDxfPicker } from '@/file-io/save-file'
import { createEditorSession } from '@/ui/editor/editor-session'
import { saveDrawing } from '../save-as'
import { startBaseline } from '../unsaved-changes'
import { useDrawingSave } from '../use-drawing-save'

function destination(name: string) {
    const stream = {
        write: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
        abort: vi.fn().mockResolvedValue(undefined),
    }

    return {
        name,
        createWritable: vi.fn().mockResolvedValue(stream),
        isSameEntry: vi.fn(async (other: { name: string }) => {
            return other.name === name
        }),
        stream,
    }
}

const MAY_BE_EMPTY = expect.objectContaining({
    summary: expect.stringContaining('it may now be empty'),
})

function editor() {
    const session = shallowRef(createEditorSession('disk'))
    const file = destination('floor.DXF')
    const pick = vi.fn().mockResolvedValue(file)
    const failed = vi.fn()

    vi.stubGlobal('showSaveFilePicker', pick)

    const actions = useDrawingSave(session, failed)
    const draw = () => {
        session.value = startCommand(session.value, lineCommand)

        for (const x of [0, 100]) {
            session.value = sendInput(session.value, {
                kind: 'point',
                point: { x, y: 0 },
            })
        }
    }

    return { ...actions, session, draw, file, pick, failed }
}

afterEach(() => vi.unstubAllGlobals())

describe('saving to disk', () => {
    it('suggests a DXF name and marks only the revision written to disk', async () => {
        const { session, pick, file } = editor()
        const { document } = session.value.history
        const baseline = startBaseline(document)
        const result = await saveDrawing({
            document,
            baseline,
            fileName: 'plan.v2.txt',
            destination: getDxfPicker(),
        })

        expect(pick).toHaveBeenCalledWith({
            suggestedName: 'plan.v2.dxf',
            excludeAcceptAllOption: true,
            types: [
                {
                    description: 'DXF drawing',
                    accept: { 'application/dxf': ['.dxf'] },
                },
            ],
        })
        expect(result).toMatchObject({
            baseline: { file, markers: { lastSaved: 0, lastExported: null } },
        })
        expect(baseline.markers.lastSaved).toBeNull()
    })

    it('cancels the picker quietly, retaining the previous destination and undo step', async () => {
        const { save, saveAs, draw, file, pick, failed, unsaved, session } =
            editor()

        await save()
        draw()
        pick.mockRejectedValueOnce(new DOMException('Cancel', 'AbortError'))
        await saveAs()
        expect(pick).toHaveBeenLastCalledWith(
            expect.objectContaining({ suggestedName: file.name }),
        )
        expect(failed).not.toHaveBeenCalled()
        expect(unsaved.value).toBe(true)
        expect(session.value.history.document.entities).toHaveLength(1)
        expect(file.createWritable).toHaveBeenCalledTimes(1)
        await save()
        expect(pick).toHaveBeenCalledTimes(2)
        expect(unsaved.value).toBe(false)
        expect(file.stream.write).toHaveBeenLastCalledWith(
            expect.stringMatching(/^LINE$/m),
        )
    })

    it.each(['write', 'close'] as const)(
        'reports a failed %s without adopting the new file',
        async (step) => {
            const { save, saveAs, file, draw, pick, failed, unsaved, session } =
                editor()
            const other = destination('other.dxf')

            await save()
            draw()
            other.stream[step].mockRejectedValueOnce(
                new DOMException('Disk full', 'AbortError'),
            )
            other.stream.abort.mockRejectedValueOnce(
                new Error('Already closed'),
            )
            pick.mockResolvedValueOnce(other)
            await saveAs()
            expect(other.stream.abort).toHaveBeenCalledOnce()
            expect(other.stream.close).toHaveBeenCalledTimes(
                step === 'write' ? 0 : 1,
            )
            expect(failed).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: "Can't save other.dxf",
                    sections: [
                        expect.objectContaining({
                            lines: ['AbortError: Disk full'],
                        }),
                    ],
                }),
            )
            expect(unsaved.value).toBe(true)
            session.value = undoSession(session.value)
            expect(unsaved.value).toBe(false)
            await save()
            expect(file.createWritable).toHaveBeenCalledTimes(2)
        },
    )

    it('trusts no revision after failing to overwrite the saved file, until a retry succeeds', async () => {
        const {
            save,
            saveAs,
            draw,
            file,
            pick,
            failed,
            unsaved,
            session,
            fileStatus,
        } = editor()
        const again = destination(file.name)

        await save()
        draw()
        again.stream.write.mockRejectedValueOnce(new Error('Disk full'))
        pick.mockResolvedValueOnce(again)
        await saveAs()
        expect(failed).toHaveBeenCalledWith(MAY_BE_EMPTY)

        session.value = undoSession(session.value)
        expect(unsaved.value).toBe(true)
        expect(fileStatus.value).toBe(file.name)

        await save()
        expect(file.createWritable).toHaveBeenCalledTimes(2)
        expect(unsaved.value).toBe(false)
        expect(fileStatus.value).toBe(`Saved: ${file.name}`)
    })

    it('trusts no revision if it cannot tell whether the saved file was picked', async () => {
        const { save, saveAs, draw, file, pick, unsaved, session } = editor()
        const other = destination('other.dxf')

        await save()
        draw()
        file.isSameEntry.mockRejectedValueOnce(new Error('Unavailable'))
        other.stream.write.mockRejectedValueOnce(new Error('Disk full'))
        pick.mockResolvedValueOnce(other)
        await saveAs()
        session.value = undoSession(session.value)
        expect(unsaved.value).toBe(true)
    })

    it('keeps an opened drawing unsaved after a failed first save, even once the edit is undone', async () => {
        const { save, resetSave, draw, file, failed, unsaved, session } =
            editor()

        resetSave('floor.dxf')
        draw()
        file.stream.close.mockRejectedValueOnce(new Error('Disk full'))
        await save()
        expect(failed).toHaveBeenCalledWith(MAY_BE_EMPTY)

        session.value = undoSession(session.value)
        expect(unsaved.value).toBe(true)

        resetSave()
        expect(unsaved.value).toBe(false)
    })

    it('still trusts the saved file after a failed Save, which leaves it intact', async () => {
        const { save, draw, file, failed, unsaved, session } = editor()

        await save()
        draw()
        file.stream.write.mockRejectedValueOnce(new Error('Disk full'))
        await save()
        expect(failed).toHaveBeenCalledOnce()
        expect(failed).not.toHaveBeenCalledWith(MAY_BE_EMPTY)
        expect(unsaved.value).toBe(true)

        session.value = undoSession(session.value)
        expect(unsaved.value).toBe(false)
    })

    it('marks a clean drawing unsaved when saving it again fails', async () => {
        const { save, file, unsaved } = editor()

        await save()
        file.createWritable.mockRejectedValueOnce(new Error('File removed'))
        await save()
        expect(unsaved.value).toBe(true)

        await save()
        expect(unsaved.value).toBe(false)
    })

    it('keeps a denied write unsaved and retries with a fresh picker', async () => {
        const { pick, file, save, failed, unsaved } = editor()

        file.createWritable.mockRejectedValueOnce(
            new DOMException('Denied', 'NotAllowedError'),
        )
        await save()
        expect(failed).toHaveBeenCalledOnce()
        expect(unsaved.value).toBe(true)
        await save()
        expect(pick).toHaveBeenCalledTimes(2)
        expect(unsaved.value).toBe(false)
    })

    it('refuses other extensions before opening a stream', async () => {
        const { save, pick, failed } = editor()
        const file = destination('plan.txt')

        pick.mockResolvedValueOnce(file)
        await save()
        expect(file.createWritable).not.toHaveBeenCalled()
        expect(failed).toHaveBeenCalledOnce()
    })

    it('never sends a different drawing to an existing destination', async () => {
        const { session, pick } = editor()
        const baseline = startBaseline(session.value.history.document)
        const { document } = createEditorSession('other').history
        const result = await saveDrawing({
            document,
            baseline,
            destination: getDxfPicker(),
        })

        expect(result).toHaveProperty('report')
        expect(pick).not.toHaveBeenCalled()
    })

    it('ignores a completion after replacing the drawing', async () => {
        const { save, resetSave, session, fileStatus, pick, draw, unsaved } =
            editor()

        draw()

        const writing = save()

        session.value = createEditorSession('replacement')
        resetSave('second.dxf')
        await writing
        expect(unsaved.value).toBe(false)
        expect(fileStatus.value).toBeUndefined()
        await save()
        expect(pick).toHaveBeenCalledTimes(2)
        expect(pick).toHaveBeenLastCalledWith(
            expect.objectContaining({ suggestedName: 'second.dxf' }),
        )
    })
})
