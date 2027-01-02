<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef } from 'vue'
import { type Command } from './commands/command'
import {
    canRedo,
    canUndo,
    redoSession,
    startCommand,
    undoSession,
    type CommandSession,
} from './commands/command-session'
import { type Vector2 } from './geometry/math/vector'
import { type WorldPick } from './viewport/hit-test'

import CommandLine from './ui/commands/components/CommandLine.vue'
import CommandToolbar from './ui/commands/components/CommandToolbar.vue'

import DrawingViewport from './ui/editor/components/DrawingViewport.vue'
import StatusBar from './ui/editor/components/StatusBar.vue'
import {
    clickViewport,
    createEditorSession,
    sessionScene,
} from './ui/editor/editor-session'
import { exposeTestHook } from './ui/editor/test-hook'

import FilePicker from './ui/files/components/FilePicker.vue'
import ImportReportDialog from './ui/files/components/ImportReportDialog.vue'
import NoticeBar from './ui/files/components/NoticeBar.vue'
import { type ImportReport } from './ui/files/import-report'
import {
    readDrawing,
    type DrawingDetails,
    type DrawingNotice,
    type PickedDrawing,
} from './ui/files/open-drawing'
import { useUnloadWarning, useUnsavedTitle } from './ui/files/unsaved-changes'
import { useDrawingSave } from './ui/files/use-drawing-save'

const cursor = shallowRef<Vector2>()
const session = shallowRef(createEditorSession())
const ortho = shallowRef(false)
const gridSnap = shallowRef(false)
const pendingDialog = shallowRef<PickedDrawing | 'new'>()
const report = computed(() => {
    if (pendingDialog.value === 'new') {
        return {
            title: 'Start a new drawing?',
            summary: 'The new drawing will be empty and use millimeters.',
            action: 'Start a new drawing',
            sections: [],
        }
    }

    return pendingDialog.value?.report
})
const notice = shallowRef<DrawingNotice>()
// A failed write takes priority without losing a pending Open report.
const saveError = shallowRef<ImportReport>()
const { save, saveAs, resetSave, saving, unsaved, fileStatus, diskSave } =
    useDrawingSave(session, (error) => {
        saveError.value = error
    })
const scene = computed(() =>
    sessionScene(session.value, {
        ortho: ortho.value,
        gridSnap: gridSnap.value,
    }),
)
const viewport =
    useTemplateRef<InstanceType<typeof DrawingViewport>>('viewport')
const picker = useTemplateRef<InstanceType<typeof FilePicker>>('picker')
let pendingRead: Promise<PickedDrawing> | undefined

exposeTestHook({ drawing: () => session.value.history.document })
useUnsavedTitle(() => unsaved.value)
// Leaving during a write can leave the chosen file empty.
useUnloadWarning(() => unsaved.value || saving.value)

/** Replaces the drawing, starting with no unsaved changes, with its notice and file name if it has them. */
function replaceDrawing(
    next: CommandSession,
    details: DrawingDetails = {},
): void {
    // The current drawing can still be the only copy until the stream closes.
    if (saving.value) {
        return
    }

    pendingRead = undefined
    session.value = next
    notice.value = details.notice
    resetSave(details.fileName)
}

function newDrawing(): void {
    if (unsaved.value) {
        pendingRead = undefined
        pendingDialog.value = 'new'

        return
    }

    replaceDrawing(createEditorSession())
}

/** A new report takes precedence over any file still being read. */
function showReport(drawing: PickedDrawing): void {
    pendingRead = undefined
    pendingDialog.value = drawing
}

/** Ignore an earlier read even if it finishes while the new picker is open. */
function chooseFile(): void {
    pendingRead = undefined
    picker.value?.choose()
}

/** Only the latest Open can show its report. */
async function readFile(file: File): Promise<void> {
    const read = readDrawing(file)

    pendingRead = read

    const drawing = await read

    if (pendingRead === read) {
        showReport(drawing)
    }
}

function closeReport(): void {
    pendingDialog.value = undefined
}

/** New keeps the camera. Open and Import fit the replacement drawing. */
async function confirmReplacement(): Promise<void> {
    const opened = pendingDialog.value

    closeReport()

    if (opened === 'new') {
        replaceDrawing(createEditorSession())

        return
    }

    if (opened?.session === undefined) {
        return
    }

    replaceDrawing(opened.session, opened)
    await nextTick()
    zoomExtents()
}

/** Starts a command from the toolbar. */
function start(command: Command): void {
    session.value = startCommand(session.value, command)
}

/** Passes a click in the viewport to the running command, or selects with it. */
function pick(click: WorldPick): void {
    session.value = clickViewport(session.value, click)
}

/** Takes back the last undo step. */
function undo(): void {
    session.value = undoSession(session.value)
}

/** Brings back the last undone step. */
function redo(): void {
    session.value = redoSession(session.value)
}

/** Turns ortho mode on or off, also while a command runs. */
function toggleOrtho(): void {
    ortho.value = !ortho.value
}

/** Turns grid snap on or off, also while a command runs. */
function toggleGridSnap(): void {
    gridSnap.value = !gridSnap.value
}

/** Fits everything visible in the viewport. */
function zoomExtents(): void {
    viewport.value?.zoomExtents()
}

/** The point a click in the viewport would give now, if the pointer is over it. */
function aim(): Vector2 | undefined {
    return viewport.value?.aim()
}
</script>

<template>
    <header class="app-header">
        <h1>basic-cad</h1>
        <NoticeBar v-if="notice" :notice="notice" @show="showReport" />
    </header>
    <CommandToolbar
        :active="session.active?.command"
        :can-undo="canUndo(session)"
        :can-redo="canRedo(session)"
        :read-only="session.readOnly"
        :disk-save="diskSave"
        :saving="saving"
        @new-drawing="newDrawing"
        @open-file="chooseFile"
        @save="save"
        @save-as="saveAs"
        @start="start"
        @undo="undo"
        @redo="redo"
        @zoom-extents="zoomExtents"
    />
    <DrawingViewport
        ref="viewport"
        :scene="scene"
        @cursor="cursor = $event"
        @pick="pick"
    />
    <CommandLine
        :session="session"
        :paused="report !== undefined || saveError !== undefined"
        :aim="aim"
        @change="session = $event"
        @save="save"
        @toggle-ortho="toggleOrtho"
    />
    <StatusBar
        :cursor="cursor"
        :file-status="fileStatus"
        :unsaved="unsaved"
        :ortho="ortho"
        :grid-snap="gridSnap"
        @toggle-ortho="toggleOrtho"
        @toggle-grid-snap="toggleGridSnap"
    />
    <FilePicker ref="picker" @pick="readFile" />
    <ImportReportDialog
        v-if="saveError"
        :report="saveError"
        @cancel="saveError = undefined"
    />
    <ImportReportDialog
        v-else-if="report"
        :report="report"
        :unsaved="unsaved"
        :saving="saving"
        @open="confirmReplacement"
        @cancel="closeReport"
    />
</template>
