<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import { type ImportReport } from './import-report'

defineProps<{ report: ImportReport }>()

const emit = defineEmits<{ open: []; cancel: [] }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')

onMounted(() => dialog.value?.showModal())
</script>

<template>
    <dialog
        ref="dialog"
        class="report"
        aria-labelledby="import-report-title"
        @close="emit('cancel')"
    >
        <h2 id="import-report-title" class="title">{{ report.title }}</h2>
        <p class="summary">{{ report.summary }}</p>
        <div class="sections">
            <details
                v-for="{ kind, title, lines } in report.sections"
                :key="kind"
                :open="kind !== 'metadata'"
            >
                <summary>{{ title }} ({{ lines.length }})</summary>
                <ul class="lines">
                    <li v-for="line in lines" :key="line">{{ line }}</li>
                </ul>
            </details>
        </div>
        <div class="actions">
            <button
                type="button"
                class="action"
                :autofocus="!report.canOpen"
                @click="emit('cancel')"
            >
                {{ report.canOpen ? 'Cancel' : 'Close' }}
            </button>
            <button
                v-if="report.canOpen"
                type="button"
                class="action primary"
                autofocus
                @click="emit('open')"
            >
                {{ report.readOnly ? 'Open read-only' : 'Open' }}
            </button>
        </div>
    </dialog>
</template>

<style scoped>
.report {
    width: min(560px, 100vw - 64px);
    max-height: min(560px, 100dvh - 64px);
    padding: 16px;
    border: 1px solid #33404e;
    border-radius: 6px;
    color: inherit;
    background: #1d2732;
    color-scheme: dark;
    font-size: 13px;
    line-height: 20px;
}

.report[open] {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.report::backdrop {
    background: rgb(0 0 0 / 50%);
}

.title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
}

.summary {
    margin: 0;
}

.sections {
    min-height: 0;
    overflow-y: auto;
}

.lines {
    margin: 4px 0 8px;
    padding-left: 20px;
    color: #9fb0c2;
    overflow-wrap: anywhere;
}

.actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
}

.action {
    padding: 5px 16px;
    border: 1px solid #4d6a88;
    border-radius: 4px;
    color: inherit;
    background: none;
    font: inherit;
}

.action:hover {
    background: #2a3643;
}

.primary,
.primary:hover {
    background: #2c4258;
}

.action:focus-visible {
    outline: 2px solid #7fb4e6;
    outline-offset: 1px;
}
</style>
