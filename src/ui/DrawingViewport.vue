<script setup lang="ts">
import { markRaw, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { type Vector2 } from '../geometry/vector'
import { ViewportEngine } from '../viewport/viewport-engine'

const emit = defineEmits<{ cursor: [point: Vector2] }>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const overlay = useTemplateRef<HTMLCanvasElement>('overlay')
let engine: ViewportEngine | undefined

onMounted(() => {
    if (canvas.value && overlay.value) {
        engine = markRaw(
            new ViewportEngine(
                { drawing: canvas.value, overlay: overlay.value },
                (point) => emit('cursor', point),
            ),
        )
    }
})

onBeforeUnmount(() => engine?.dispose())
</script>

<template>
    <main class="viewport" aria-label="Drawing viewport">
        <canvas ref="canvas" class="drawing-canvas" aria-hidden="true"></canvas>
        <canvas
            ref="overlay"
            class="overlay-canvas"
            aria-hidden="true"
        ></canvas>
    </main>
</template>

<style scoped>
.viewport {
    position: relative;
    min-width: 0;
    min-height: 0;
}

.drawing-canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: none;
}

.overlay-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}
</style>
