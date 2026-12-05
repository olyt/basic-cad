<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { type Command } from './commands/command'
import {
    canRedo,
    canUndo,
    redoSession,
    sendInput,
    startCommand,
    undoSession,
} from './commands/command-session'
import { type Vector2 } from './geometry/vector'
import CommandLine from './ui/CommandLine.vue'
import CommandToolbar from './ui/CommandToolbar.vue'
import DrawingViewport from './ui/DrawingViewport.vue'
import { createEditorSession, sessionScene } from './ui/editor-session'
import StatusBar from './ui/StatusBar.vue'

const cursor = shallowRef<Vector2>()
const session = shallowRef(createEditorSession())
const scene = computed(() => sessionScene(session.value))

/** Starts a command from the toolbar. */
function start(command: Command): void {
    session.value = startCommand(session.value, command)
}

/** Passes a point picked in the viewport to the running command. */
function pick(point: Vector2): void {
    session.value = sendInput(session.value, { kind: 'point', point })
}

/** Takes back the last undo step. */
function undo(): void {
    session.value = undoSession(session.value)
}

/** Brings back the last undone step. */
function redo(): void {
    session.value = redoSession(session.value)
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
    />
    <DrawingViewport :scene="scene" @cursor="cursor = $event" @pick="pick" />
    <CommandLine :session="session" @change="session = $event" />
    <StatusBar :cursor="cursor" />
</template>
