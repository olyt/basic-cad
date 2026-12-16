<script setup lang="ts">
import { useTemplateRef } from 'vue'

const emit = defineEmits<{ pick: [file: File] }>()
const input = useTemplateRef<HTMLInputElement>('input')

/** Shows the browser's file picker. */
function choose(): void {
    input.value?.click()
}

/** Hands over the picked file. */
function pick({ target }: Event): void {
    const field = target as HTMLInputElement
    const file = field.files?.[0]

    if (file !== undefined) {
        emit('pick', file)
    }

    // Otherwise picking the same file again would change nothing.
    field.value = ''
}

defineExpose({ choose })
</script>

<template>
    <input ref="input" type="file" accept=".dxf" hidden @change="pick" />
</template>
