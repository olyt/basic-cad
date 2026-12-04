<script setup lang="ts">
import { markRaw, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { ViewportEngine } from '../viewport/viewport-engine'

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
let engine: ViewportEngine | undefined

onMounted(() => {
    if (canvas.value) {
        engine = markRaw(new ViewportEngine(canvas.value))
    }
})

onBeforeUnmount(() => engine?.dispose())
</script>

<template>
    <main class="viewport" aria-label="Drawing viewport">
        <canvas ref="canvas" class="drawing-canvas" aria-hidden="true"></canvas>
    </main>
</template>

<style scoped>
.viewport {
    min-width: 0;
    min-height: 0;
}

.drawing-canvas {
    display: block;
    width: 100%;
    height: 100%;
}
</style>
