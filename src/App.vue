<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue'
import { type Command } from './commands/command'
import {
    canRedo,
    canUndo,
    redoSession,
    startCommand,
    undoSession,
} from './commands/command-session'
import { type Vector2 } from './geometry/vector'
import CommandLine from './ui/CommandLine.vue'
import CommandToolbar from './ui/CommandToolbar.vue'
import DrawingViewport from './ui/DrawingViewport.vue'
import {
    clickViewport,
    createEditorSession,
    sessionScene,
} from './ui/editor-session'
import StatusBar from './ui/StatusBar.vue'
import { exposeTestHook } from './ui/test-hook'
import { type WorldPick } from './viewport/hit-test'

const cursor = shallowRef<Vector2>()
const session = shallowRef(createEditorSession())
const scene = computed(() => sessionScene(session.value))
const viewport =
    useTemplateRef<InstanceType<typeof DrawingViewport>>('viewport')

exposeTestHook({ drawing: () => session.value.history.document })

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
    </header>
    <CommandToolbar
        :active="session.active?.command"
        :can-undo="canUndo(session)"
        :can-redo="canRedo(session)"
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
    <CommandLine :session="session" @change="session = $event" />
    <StatusBar :cursor="cursor" />
</template>
