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
import { type Vector2 } from './geometry/vector'
import CommandLine from './ui/CommandLine.vue'
import CommandToolbar from './ui/CommandToolbar.vue'
import DrawingViewport from './ui/DrawingViewport.vue'
import {
    clickViewport,
    createEditorSession,
    prepareForSave,
    sessionScene,
} from './ui/editor-session'
import FilePicker from './ui/FilePicker.vue'
import ImportReportDialog from './ui/ImportReportDialog.vue'
import NoticeBar from './ui/NoticeBar.vue'
import {
    readDrawing,
    type DrawingDetails,
    type DrawingNotice,
    type PickedDrawing,
} from './ui/open-drawing'
import { saveAsDownload } from './ui/save-as'
import StatusBar from './ui/StatusBar.vue'
import { exposeTestHook } from './ui/test-hook'
import {
    downloadStatus,
    hasUnsavedChanges,
    startBaseline,
    useUnsavedTitle,
} from './ui/unsaved-changes'
import { type WorldPick } from './viewport/hit-test'

const cursor = shallowRef<Vector2>()
const session = shallowRef(createEditorSession())
const baseline = shallowRef(startBaseline(session.value.history.document))
const pendingChanges = computed(
    () => session.value.active?.step.kept !== undefined,
)
const unsaved = computed(
    () =>
        pendingChanges.value ||
        hasUnsavedChanges(session.value.history.document, baseline.value),
)
const picked = shallowRef<PickedDrawing>()
const notice = shallowRef<DrawingNotice>()
const fileName = shallowRef<string>()
const download = computed(() =>
    pendingChanges.value
        ? undefined
        : downloadStatus(session.value.history.document, baseline.value),
)
const scene = computed(() => sessionScene(session.value))
const viewport =
    useTemplateRef<InstanceType<typeof DrawingViewport>>('viewport')
const picker = useTemplateRef<InstanceType<typeof FilePicker>>('picker')
let pendingRead: Promise<PickedDrawing> | undefined

exposeTestHook({ drawing: () => session.value.history.document })
useUnsavedTitle(() => unsaved.value)

/** Replaces the drawing, starting with no unsaved changes, with its notice and file name if it has them. */
function replaceDrawing(
    next: CommandSession,
    details: DrawingDetails = {},
): void {
    pendingRead = undefined
    session.value = next
    baseline.value = startBaseline(next.history.document)
    notice.value = details.notice
    fileName.value = details.fileName
}

/** Replaces the drawing with a new, empty millimeter one. */
function newDrawing(): void {
    replaceDrawing(createEditorSession())
}

/** A new report takes precedence over any file still being read. */
function showReport(drawing: PickedDrawing): void {
    pendingRead = undefined
    picked.value = drawing
}

/** Downloads a DXF copy of the drawing, or shows why it can't. */
function saveAs(): void {
    session.value = prepareForSave(session.value)

    if (session.value.readOnly || session.value.active !== undefined) {
        return
    }

    const saved = saveAsDownload({
        document: session.value.history.document,
        baseline: baseline.value,
        fileName: fileName.value,
    })

    if ('report' in saved) {
        showReport({ report: saved.report })

        return
    }

    baseline.value = saved.baseline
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

/** Closes the import report. */
function closeReport(): void {
    picked.value = undefined
}

/** Replaces the drawing with the one in the import report, fitted in the viewport. */
async function openDrawing(): Promise<void> {
    const opened = picked.value

    closeReport()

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

/** Fits everything visible in the viewport. */
function zoomExtents(): void {
    viewport.value?.zoomExtents()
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
        @new-drawing="newDrawing"
        @open-file="chooseFile"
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
        :paused="picked !== undefined"
        @change="session = $event"
    />
    <StatusBar :cursor="cursor" :download="download" :unsaved="unsaved" />
    <FilePicker ref="picker" @pick="readFile" />
    <ImportReportDialog
        v-if="picked"
        :report="picked.report"
        @open="openDrawing"
        @cancel="closeReport"
    />
</template>
