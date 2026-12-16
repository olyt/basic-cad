import { computed, shallowRef, type ShallowRef } from 'vue'
import { type CommandSession } from '@/commands/command-session'
import { getDxfPicker } from '@/file-io/save-file'
import { prepareForSave } from '@/ui/editor/editor-session'
import { type ImportReport } from './import-report'
import { saveDrawing, type SaveRequest } from './save-as'
import {
    downloadStatus,
    hasUnsavedChanges,
    startBaseline,
} from './unsaved-changes'

export function useDrawingSave(
    session: ShallowRef<CommandSession>,
    onError: (report: ImportReport) => void,
) {
    const picker = getDxfPicker()
    const drawing = computed(() => session.value.history.document)
    const baseline = shallowRef(startBaseline(drawing.value))
    const saving = shallowRef(false)
    const failedRevision = shallowRef<number>()
    const pending = computed(
        () => session.value.active?.step.kept !== undefined,
    )
    const unsaved = computed(
        () =>
            pending.value ||
            failedRevision.value === drawing.value.revision ||
            hasUnsavedChanges(drawing.value, baseline.value),
    )
    const fileStatus = computed(() => {
        if (saving.value) {
            return 'Saving…'
        }

        const { file } = baseline.value

        if (file) {
            return unsaved.value ? file.name : `Saved: ${file.name}`
        }

        return pending.value
            ? undefined
            : downloadStatus(drawing.value, baseline.value)
    })
    let fileName: string | undefined

    function resetSave(name?: string): void {
        baseline.value = startBaseline(drawing.value)
        failedRevision.value = undefined
        fileName = name
    }

    async function write(
        destination: SaveRequest['destination'],
    ): Promise<void> {
        if (saving.value || session.value.readOnly) {
            return
        }

        session.value = prepareForSave(session.value)

        if (session.value.active !== undefined) {
            return
        }

        const before = baseline.value
        const document = drawing.value

        saving.value = true

        try {
            const result = await saveDrawing({
                document,
                baseline: before,
                fileName,
                destination,
            })

            // Edits keep the baseline. New, Open and Import replace it.
            if (baseline.value !== before || result === undefined) {
                return
            }

            if ('report' in result) {
                // A failed rewrite cannot confirm even a previously clean revision.
                if (destination && !hasUnsavedChanges(document, before)) {
                    failedRevision.value = document.revision
                }

                onError(result.report)
            } else {
                failedRevision.value = undefined
                baseline.value = result.baseline
            }
        } finally {
            saving.value = false
        }
    }

    return {
        save: () => write(baseline.value.file ?? picker),
        saveAs: () => write(picker),
        resetSave,
        saving,
        unsaved,
        fileStatus,
        diskSave: picker !== undefined,
    }
}
