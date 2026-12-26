<script setup lang="ts">
import { type Vector2 } from '@/geometry/math/vector'
import { GRID_SNAP_SPACING } from '@/viewport/grid-snap'
import { DISPLAY_PRECISION, formatPoint } from '../coordinate-format'

defineProps<{
    cursor?: Vector2
    fileStatus?: string
    unsaved: boolean
    ortho: boolean
    gridSnap: boolean
}>()

const emit = defineEmits<{ toggleOrtho: []; toggleGridSnap: [] }>()
</script>

<template>
    <footer class="status-bar">
        <button
            type="button"
            class="mode"
            :aria-pressed="ortho"
            title="Ortho (F8)"
            @click="emit('toggleOrtho')"
        >
            Ortho
        </button>
        <button
            type="button"
            class="mode"
            :aria-pressed="gridSnap"
            :title="`Grid snap (${GRID_SNAP_SPACING} units)`"
            @click="emit('toggleGridSnap')"
        >
            Grid snap
        </button>
        <output
            v-if="cursor"
            class="cursor-coordinates"
            aria-label="Cursor coordinates"
        >
            {{ formatPoint(cursor, DISPLAY_PRECISION) }}
        </output>
        <span
            v-if="fileStatus"
            class="file-status"
            role="status"
            :title="fileStatus"
        >
            {{ fileStatus }}
        </span>
        <span v-if="unsaved" class="unsaved">Unsaved changes</span>
    </footer>
</template>

<style scoped>
.status-bar {
    display: flex;
    min-width: 0;
    gap: 16px;
    min-height: 20px;
    padding: 4px 16px;
    border-top: 1px solid #33404e;
    font-size: 12px;
    line-height: 20px;
}

.mode {
    flex-shrink: 0;
    padding: 0 8px;
    border: 1px solid #33404e;
    border-radius: 4px;
    color: #9fb0c2;
    background: none;
    font: inherit;
    line-height: 18px;
}

.mode:hover {
    background: #2a3643;
}

.mode[aria-pressed='true'] {
    border-color: #4d6a88;
    color: inherit;
    background: #2c4258;
}

.mode:focus-visible {
    outline: 2px solid #7fb4e6;
    outline-offset: 1px;
}

.cursor-coordinates {
    font-variant-numeric: tabular-nums;
}

.file-status,
.unsaved {
    margin-left: auto;
}

.file-status + .unsaved {
    margin-left: 0;
}

.file-status {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.unsaved {
    flex-shrink: 0;
    color: #e8b36a;
}
</style>
