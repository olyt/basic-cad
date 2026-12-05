<script setup lang="ts">
import { type Command } from '../commands/command'
import { TOOLS } from './tools'

defineProps<{ active?: Command }>()

const emit = defineEmits<{ start: [command: Command] }>()
</script>

<template>
    <div class="toolbar" role="toolbar" aria-label="Tools">
        <button
            v-for="{ command, icon } in TOOLS"
            :key="command.name"
            type="button"
            class="tool"
            :aria-label="command.name"
            :aria-pressed="command === active"
            :title="`${command.name} (${command.alias})`"
            @click="emit('start', command)"
        >
            <component :is="icon" />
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

.tool:hover {
    background: #2a3643;
}

.tool[aria-pressed='true'] {
    border-color: #4d6a88;
    background: #2c4258;
}

.tool:focus-visible {
    outline: 2px solid #7fb4e6;
    outline-offset: 1px;
}
</style>
