<script setup lang="ts">
import { shallowRef } from 'vue'
import { type Vector2 } from './geometry/vector'
import DrawingViewport from './ui/DrawingViewport.vue'
import StatusBar from './ui/StatusBar.vue'

const cursor = shallowRef<Vector2>()
</script>

<template>
    <header class="app-header">
        <h1>basic-cad</h1>
    </header>
    <DrawingViewport @cursor="cursor = $event" />
    <StatusBar :cursor="cursor" />
</template>
