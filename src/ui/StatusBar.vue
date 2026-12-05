<script setup lang="ts">
import { type Vector2 } from '../geometry/vector'
import { DISPLAY_PRECISION, formatPoint } from './coordinate-format'

defineProps<{ cursor?: Vector2 }>()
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
    </footer>
</template>

<style scoped>
.status-bar {
    min-height: 20px;
    padding: 4px 16px;
    border-top: 1px solid #33404e;
    font-size: 12px;
    line-height: 20px;
}

.cursor-coordinates {
    font-variant-numeric: tabular-nums;
}
</style>
