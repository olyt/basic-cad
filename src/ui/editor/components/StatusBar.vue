<script setup lang="ts">
import { type Vector2 } from '@/geometry/math/vector'
import { DISPLAY_PRECISION, formatPoint } from '../coordinate-format'

defineProps<{ cursor?: Vector2; fileStatus?: string; unsaved: boolean }>()
</script>

<template>
    <footer class="status-bar">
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
