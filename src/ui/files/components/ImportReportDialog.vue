<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from 'vue'
import { type ImportReport } from '../import-report'

const props = defineProps<{
    report: ImportReport
    unsaved?: boolean
    saving?: boolean
}>()
const emit = defineEmits<{ open: []; cancel: [] }>()
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const cancel = useTemplateRef<HTMLButtonElement>('cancel')
const discardsChanges = computed(
    () => !props.saving && props.unsaved && !!props.report.action,
)
const focusCancel = computed(
    () => !props.report.action || props.saving || props.unsaved,
)
const actionLabel = computed(() => {
    const { action } = props.report

    return action && discardsChanges.value
        ? `Discard and ${action.toLowerCase()}`
        : action
})

onMounted(() => dialog.value?.showModal())

// A save can finish after Undo while this dialog is already open.
watch(discardsChanges, (warn) => {
    if (warn) {
        cancel.value?.focus()
    }
})
</script>

<template>
    <dialog
        ref="dialog"
        class="report"
        aria-labelledby="import-report-title"
        :aria-describedby="discardsChanges ? 'discard-warning' : undefined"
        @close="emit('cancel')"
    >
        <h2 id="import-report-title" class="title">{{ report.title }}</h2>
        <p v-if="saving && report.action" role="status">
            Waiting for the current drawing to finish saving.
        </p>
        <p v-else-if="discardsChanges" id="discard-warning" class="warning">
            You will lose unsaved changes to the current drawing.
        </p>
        <p class="summary">{{ report.summary }}</p>
        <div v-if="report.sections.length" class="sections">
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
                ref="cancel"
                type="button"
                class="action"
                :autofocus="focusCancel"
                @click="emit('cancel')"
            >
                {{ report.action ? 'Cancel' : 'Close' }}
            </button>
            <button
                v-if="report.action"
                type="button"
                class="action primary"
                :disabled="saving"
                :autofocus="!focusCancel"
                @click="emit('open')"
            >
                {{ actionLabel }}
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

.summary,
[role='status'] {
    margin: 0;
}

.warning {
    margin: 0;
    color: #e8b36a;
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

.action:disabled {
    opacity: 0.5;
}

.action:focus-visible {
    outline: 2px solid #7fb4e6;
    outline-offset: 1px;
}
</style>
