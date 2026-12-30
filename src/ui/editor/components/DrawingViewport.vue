<script setup lang="ts">
import { markRaw, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { type Vector2 } from '@/geometry/math/vector'
import { type WorldPick } from '@/viewport/hit-test'
import { ViewportEngine, type Scene } from '@/viewport/viewport-engine'

const props = defineProps<{ scene: Scene }>()
const emit = defineEmits<{
    cursor: [point: Vector2]
    pick: [pick: WorldPick]
}>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const overlay = useTemplateRef<HTMLCanvasElement>('overlay')
let engine: ViewportEngine | undefined

onMounted(() => {
    if (canvas.value && overlay.value) {
        engine = markRaw(
            new ViewportEngine(
                { drawing: canvas.value, overlay: overlay.value },
                {
                    onCursor: (point) => emit('cursor', point),
                    onPick: (pick) => emit('pick', pick),
                },
            ),
        )
        engine.show(props.scene)
    }
})

watch(
    () => props.scene,
    (scene) => engine?.show(scene),
)

/** Fits everything visible in the viewport. */
function zoomExtents(): void {
    engine?.zoomExtents()
}

/** The point a click at the pointer would give, or undefined while the pointer is elsewhere. */
function aim(): Vector2 | undefined {
    return engine?.aim()
}

defineExpose({ zoomExtents, aim })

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
