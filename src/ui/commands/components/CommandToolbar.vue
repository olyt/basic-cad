<script setup lang="ts">
import { type Command } from '@/commands/command'
import NewIcon from '@/ui/icons/NewIcon.vue'
import OpenIcon from '@/ui/icons/OpenIcon.vue'
import RedoIcon from '@/ui/icons/RedoIcon.vue'
import SaveAsIcon from '@/ui/icons/SaveAsIcon.vue'
import SaveIcon from '@/ui/icons/SaveIcon.vue'
import UndoIcon from '@/ui/icons/UndoIcon.vue'
import ZoomExtentsIcon from '@/ui/icons/ZoomExtentsIcon.vue'
import { TOOLS } from '../tools'

defineProps<{
    active?: Command
    canUndo: boolean
    canRedo: boolean
    readOnly: boolean
    diskSave?: boolean
    saving?: boolean
}>()

const emit = defineEmits<{
    newDrawing: []
    openFile: []
    save: []
    saveAs: []
    start: [command: Command]
    undo: []
    redo: []
    zoomExtents: []
}>()
</script>

<template>
    <div class="toolbar" role="toolbar" aria-label="Tools">
        <button
            type="button"
            class="tool"
            aria-label="New"
            title="New drawing"
            :disabled="saving"
            @click="emit('newDrawing')"
        >
            <NewIcon />
        </button>
        <button
            type="button"
            class="tool"
            aria-label="Open"
            title="Open DXF file"
            @click="emit('openFile')"
        >
            <OpenIcon />
        </button>
        <button
            type="button"
            class="tool"
            aria-label="Save"
            :title="
                diskSave
                    ? 'Save (Ctrl/Cmd+S)'
                    : 'Save (Ctrl/Cmd+S, downloads a DXF copy)'
            "
            :disabled="readOnly || saving"
            @click="emit('save')"
        >
            <SaveIcon />
        </button>
        <button
            type="button"
            class="tool"
            aria-label="Save As"
            :title="diskSave ? 'Save As' : 'Save As (downloads a DXF copy)'"
            :disabled="readOnly || saving"
            @click="emit('saveAs')"
        >
            <SaveAsIcon />
        </button>
        <span class="divider" aria-hidden="true"></span>
        <button
            type="button"
            class="tool"
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
            :disabled="!canUndo"
            @click="emit('undo')"
        >
            <UndoIcon />
        </button>
        <button
            type="button"
            class="tool"
            aria-label="Redo"
            title="Redo (Ctrl/Cmd+Shift+Z)"
            :disabled="!canRedo"
            @click="emit('redo')"
        >
            <RedoIcon />
        </button>
        <span class="divider" aria-hidden="true"></span>
        <button
            v-for="{ command, icon } in TOOLS"
            :key="command.name"
            type="button"
            class="tool"
            :aria-label="command.name"
            :aria-pressed="command === active"
            :disabled="readOnly"
            :title="`${command.name} (${command.alias})`"
            @click="emit('start', command)"
        >
            <component :is="icon" />
        </button>
        <span class="divider" aria-hidden="true"></span>
        <button
            type="button"
            class="tool"
            aria-label="Zoom extents"
            title="Zoom extents (double-click the middle button)"
            @click="emit('zoomExtents')"
        >
            <ZoomExtentsIcon />
        </button>
    </div>
</template>

<style scoped>
.toolbar {
    display: flex;
    gap: 4px;
    padding: 4px 8px;
    border-bottom: 1px solid #33404e;
}

.tool {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    color: inherit;
    background: none;
}

.tool:hover:enabled {
    background: #2a3643;
}

.tool:disabled {
    opacity: 0.35;
}

.tool[aria-pressed='true'] {
    border-color: #4d6a88;
    background: #2c4258;
}

.divider {
    width: 1px;
    margin: 4px;
    background: #33404e;
}

.tool:focus-visible {
    outline: 2px solid #7fb4e6;
    outline-offset: 1px;
}
</style>
