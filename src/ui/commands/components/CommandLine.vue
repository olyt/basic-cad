<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { commandPrompt, type CommandSession } from '@/commands/command-session'
import { type Vector2 } from '@/geometry/math/vector'
import { useCommandKeys } from '../command-keys'

const props = defineProps<{
    session: CommandSession
    paused?: boolean
    aim?: () => Vector2 | undefined
}>()
const emit = defineEmits<{
    change: [session: CommandSession]
    save: []
    toggleOrtho: []
}>()
const text = ref('')
const input = useTemplateRef<HTMLInputElement>('input')

// Unsubmitted text belongs to the current drawing and command.
watch(
    [
        () => props.session.history.document.id,
        () => props.session.active?.command,
    ],
    () => {
        text.value = ''
    },
)

useCommandKeys({
    session: () => props.session,
    paused: () => props.paused,
    text,
    input,
    aim: () => props.aim?.(),
    onChange: (session) => emit('change', session),
    onSave: () => emit('save'),
    onToggleOrtho: () => emit('toggleOrtho'),
})
</script>

<template>
    <section class="command-line" aria-label="Command line">
        <p class="message" role="status">{{ session.message }}</p>
        <label class="prompt">
            <span class="prompt-text">{{ commandPrompt(session) }}</span>
            <input
                ref="input"
                v-model="text"
                class="command-input"
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck="false"
            />
        </label>
    </section>
</template>

<style scoped>
.command-line {
    padding: 4px 16px;
    border-top: 1px solid #33404e;
    font-size: 13px;
    line-height: 20px;
}

.command-line:focus-within {
    background: #212c38;
}

.message {
    min-height: 20px;
    margin: 0;
    color: #e8b36a;
}

.prompt {
    display: flex;
    gap: 8px;
}

.prompt-text {
    color: #9fb0c2;
}

.command-input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: none;
    outline: none;
    color: inherit;
    background: none;
    font: inherit;
}
</style>
