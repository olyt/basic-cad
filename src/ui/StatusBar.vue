<script setup lang="ts">
import { type Vector2 } from '../geometry/vector'
import { DISPLAY_PRECISION, formatPoint } from './coordinate-format'

defineProps<{ cursor?: Vector2; download?: string; unsaved: boolean }>()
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
        <span v-if="download" class="download">{{ download }}</span>
        <span v-if="unsaved" class="unsaved">Unsaved changes</span>
    </footer>
</template>

<style scoped>
.status-bar {
    display: flex;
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

.download,
.unsaved {
    margin-left: auto;
}

.download + .unsaved {
    margin-left: 0;
}

.unsaved {
    color: #e8b36a;
}
</style>
