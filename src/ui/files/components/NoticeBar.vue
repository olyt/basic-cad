<script setup lang="ts">
import { type DrawingNotice, type PickedDrawing } from '../open-drawing'

defineProps<{ notice: DrawingNotice }>()

const emit = defineEmits<{ show: [picked: PickedDrawing] }>()
</script>

<template>
    <p class="notice">
        <span>{{ notice.message }}</span>
        <button
            type="button"
            class="notice-button"
            @click="emit('show', notice.opens)"
        >
            {{ notice.button }}
        </button>
    </p>
</template>

<style scoped>
.notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin: 8px 0 0;
    padding: 6px 12px;
    border: 1px solid #6b5530;
    border-radius: 4px;
    color: #e8b36a;
    background: #2b2a24;
    font-size: 13px;
    line-height: 20px;
}

.notice-button {
    padding: 1px 10px;
    border: 1px solid #6b5530;
    border-radius: 4px;
    color: inherit;
    background: none;
    font: inherit;
}

.notice-button:hover {
    background: #3a3628;
}

.notice-button:focus-visible {
    outline: 2px solid #7fb4e6;
    outline-offset: 1px;
}
</style>
