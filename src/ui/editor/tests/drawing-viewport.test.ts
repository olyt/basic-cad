import { createRenderer, h, nextTick, ref, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLine, type Curve } from '@/geometry/curves/curve'
import { type Vector2 } from '@/geometry/math/vector'
import { drawCrosshair } from '@/viewport/crosshair'
import { drawCurves, drawInkedCurves, type InkedCurve } from '@/viewport/curves'
import { drawGrid } from '@/viewport/grid'
import { type SnapPoint } from '@/viewport/snap'
import { drawSnapMarker } from '@/viewport/snap-marker'
import {
    INITIAL_CAMERA,
    screenToWorld,
    worldToScreen,
    type View,
} from '@/viewport/view-transform'
import { type Scene, type SceneContent } from '@/viewport/viewport-engine'
import DrawingViewport from '../components/DrawingViewport.vue'

vi.mock('@/viewport/grid', () => ({ drawGrid: vi.fn() }))
vi.mock('@/viewport/crosshair', () => ({ drawCrosshair: vi.fn() }))
vi.mock('@/viewport/curves', () => ({
    drawCurves: vi.fn(),
    drawInkedCurves: vi.fn(),
}))
vi.mock('@/viewport/snap-marker', () => ({ drawSnapMarker: vi.fn() }))

type Listener = (event: object) => void

/** The view the engine drew last. */
function lastView(): View {
    return vi.mocked(drawGrid).mock.lastCall![1]
}

interface ExposedViewport {
    zoomExtents(): void
    aim(): Vector2 | undefined
}

const emptyScene: Scene = {
    content: () => ({ curves: [], selected: [] }),
    preview: () => [],
    snap: () => undefined,
    constrain: (point) => point,
    extents: () => undefined,
}

/** Mounts the viewport on the fake drawing and overlay canvases, in template order. */
function mountViewport(
    { canvas, overlay }: { canvas: object; overlay: object },
    {
        onCursor = vi.fn(),
        onPick = vi.fn(),
        scene = shallowRef(emptyScene),
        viewport = ref<ExposedViewport>(),
    } = {},
) {
    const canvases = [canvas, overlay]
    // Vue runs template refs and lifecycle hooks. Only the canvases need a DOM implementation.
    const renderer = createRenderer<object, object>({
        createElement: (tag) => (tag === 'canvas' ? canvases.shift()! : {}),
        createText: () => ({}),
        createComment: () => ({}),
        insert: () => {},
        remove: () => {},
        setText: () => {},
        setElementText: () => {},
        patchProp: () => {},
        parentNode: () => null,
        nextSibling: () => null,
    })
    const app = renderer.createApp(() =>
        h(DrawingViewport, {
            ref: viewport,
            scene: scene.value,
            onCursor,
            onPick,
        }),
    )

    app.mount({})

    return app
}

function viewportBrowser() {
    let nextFrame = 0
    const frames = new Map<number, FrameRequestCallback>()
    const observers = new Map<object, () => void>()
    const media = new Map<string, Set<() => void>>()
    const css = { left: 10, top: 20, width: 220, height: 140 }
    const input = new Map<string, Set<Listener>>()
    const inputOptions = new Map<string, AddEventListenerOptions>()
    const context = { setTransform: vi.fn(), clearRect: vi.fn() }
    const overlayContext = { setTransform: vi.fn(), clearRect: vi.fn() }
    const window = {
        devicePixelRatio: 2,
        requestAnimationFrame(callback: FrameRequestCallback) {
            const id = ++nextFrame

            frames.set(id, callback)

            return id
        },
        cancelAnimationFrame: (id: number) => frames.delete(id),
        matchMedia(query: string) {
            const listeners = media.get(query) ?? new Set<() => void>()

            media.set(query, listeners)

            return {
                addEventListener(type: string, listener: () => void) {
                    if (type === 'change') {
                        listeners.add(listener)
                    }
                },
                removeEventListener(type: string, listener: () => void) {
                    if (type === 'change') {
                        listeners.delete(listener)
                    }
                },
            }
        },
    }
    const canvas = {
        [Symbol.toStringTag]: 'HTMLCanvasElement',
        ownerDocument: { defaultView: window },
        width: 300,
        height: 150,
        getContext: (kind: string) => (kind === '2d' ? context : null),
        getBoundingClientRect: () => css,
        setPointerCapture: vi.fn(),
        // eslint-disable-next-line max-params -- mirrors the DOM addEventListener signature
        addEventListener(
            type: string,
            listener: Listener,
            options: AddEventListenerOptions,
        ) {
            const group = input.get(type) ?? new Set<Listener>()

            input.set(type, group)
            inputOptions.set(type, options)
            group.add(listener)
            options.signal?.addEventListener('abort', () =>
                group.delete(listener),
            )
        },
    }

    const overlay = {
        [Symbol.toStringTag]: 'HTMLCanvasElement',
        width: 300,
        height: 150,
        getContext: (kind: string) => (kind === '2d' ? overlayContext : null),
    }

    class TestResizeObserver {
        constructor(private readonly notify: () => void) {}

        observe(target: object) {
            expect(target).toBe(canvas)
            observers.set(this, this.notify)
        }

        disconnect() {
            observers.delete(this)
        }
    }

    vi.stubGlobal('window', window)
    vi.stubGlobal('ResizeObserver', TestResizeObserver)

    return {
        canvas,
        context,
        overlay,
        overlayContext,
        frames,
        observers,
        setSize(width: number, height: number) {
            css.width = width
            css.height = height

            for (const notify of observers.values()) {
                notify()
            }
        },
        setDensity(density: number) {
            const oldQuery = `(resolution: ${window.devicePixelRatio}dppx)`
            const listeners = [...(media.get(oldQuery) ?? [])]

            window.devicePixelRatio = density

            for (const notify of listeners) {
                notify()
            }
        },
        listenerCount: () =>
            [...media.values()].reduce((sum, group) => sum + group.size, 0),
        inputCount: () =>
            [...input.values()].reduce((sum, group) => sum + group.size, 0),
        inputOptions,
        dispatch(type: string, event: object) {
            for (const listener of [...(input.get(type) ?? [])]) {
                listener(event)
            }
        },
        flushFrame() {
            const pending = [...frames.values()]

            frames.clear()

            for (const paint of pending) {
                paint(0)
            }
        },
    }
}

afterEach(() => vi.unstubAllGlobals())

describe('drawing viewport lifecycle', () => {
    it('coalesces resizes, paints the latest size and stays idle between changes', () => {
        const browser = viewportBrowser()
        const app = mountViewport(browser)

        browser.flushFrame()
        expect(browser.canvas).toMatchObject({ width: 440, height: 280 })
        expect(drawGrid).toHaveBeenCalledTimes(1)
        expect(browser.context.setTransform).toHaveBeenLastCalledWith(
            2,
            0,
            0,
            2,
            0,
            0,
        )

        browser.setSize(220, 140)
        browser.flushFrame()
        expect(drawGrid).toHaveBeenCalledTimes(1)
        expect(browser.frames.size).toBe(0)

        browser.setSize(160, 80)
        browser.setSize(112, 73)
        expect(browser.frames.size).toBe(1)
        browser.flushFrame()
        expect(browser.canvas).toMatchObject({ width: 224, height: 146 })
        expect(drawGrid).toHaveBeenCalledTimes(2)
        expect(browser.frames.size).toBe(0)
        app.unmount()
    })

    it('redraws a fractional layout resize even when the bitmap rounds to the same size', () => {
        const browser = viewportBrowser()
        const app = mountViewport(browser)

        browser.flushFrame()
        browser.setSize(220.2, 140.1)
        browser.flushFrame()
        expect(browser.canvas).toMatchObject({ width: 440, height: 280 })
        expect(drawGrid).toHaveBeenLastCalledWith(browser.context, {
            ...INITIAL_CAMERA,
            width: 220.2,
            height: 140.1,
        })
        expect(browser.context.setTransform).toHaveBeenLastCalledWith(
            440 / 220.2,
            0,
            0,
            280 / 140.1,
            0,
            0,
        )
        app.unmount()
    })

    it('redraws when display density changes without a layout resize', () => {
        const browser = viewportBrowser()
        const app = mountViewport(browser)

        browser.flushFrame()
        browser.setDensity(1.5)
        browser.flushFrame()
        expect(browser.canvas).toMatchObject({ width: 330, height: 210 })
        browser.setDensity(1)
        browser.flushFrame()
        expect(browser.canvas).toMatchObject({ width: 220, height: 140 })
        expect(drawGrid).toHaveBeenCalledTimes(3)
        expect(browser.listenerCount()).toBe(1)
        expect(browser.frames.size).toBe(0)
        app.unmount()
    })

    it('zooms around the cursor in one redraw and keeps the page from scrolling', () => {
        const browser = viewportBrowser()
        const app = mountViewport(browser)
        const preventDefault = vi.fn()
        const notch = { deltaMode: 0, deltaY: -100, clientX: 70, clientY: 50 }
        const anchor = { x: 60, y: 30 }
        const before = { ...INITIAL_CAMERA, width: 220, height: 140 }

        browser.flushFrame()
        browser.dispatch('wheel', { ...notch, preventDefault })
        browser.dispatch('wheel', {
            ...notch,
            deltaMode: 1,
            deltaY: -6.25,
            preventDefault,
        })
        browser.dispatch('wheel', { ...notch, deltaY: 0, preventDefault })
        expect(browser.inputOptions.get('wheel')?.passive).toBe(false)
        expect(preventDefault).toHaveBeenCalledTimes(3)
        expect(browser.frames.size).toBe(1)
        browser.flushFrame()

        const zoomed = lastView()
        const fixed = screenToWorld(before, anchor)

        expect(drawGrid).toHaveBeenCalledTimes(2)
        expect(zoomed.scale).toBeCloseTo(1.44, 12)
        expect(worldToScreen(zoomed, fixed).x).toBeCloseTo(anchor.x, 9)
        expect(worldToScreen(zoomed, fixed).y).toBeCloseTo(anchor.y, 9)
        app.unmount()
    })

    it('pans only while the middle button drags', () => {
        const browser = viewportBrowser()
        const app = mountViewport(browser)
        const press = (button: number, [clientX, clientY]: number[]) =>
            browser.dispatch('pointerdown', {
                button,
                pointerId: 1,
                clientX,
                clientY,
            })
        const move = (buttons: number, [clientX, clientY]: number[]) =>
            browser.dispatch('pointermove', {
                buttons,
                pointerId: 1,
                clientX,
                clientY,
            })

        browser.flushFrame()

        const grabbed = screenToWorld(lastView(), { x: 90, y: 40 })

        press(0, [100, 60])
        move(1, [130, 40])
        browser.flushFrame()
        expect(browser.canvas.setPointerCapture).not.toHaveBeenCalled()
        expect(drawGrid).toHaveBeenCalledTimes(1)

        press(1, [100, 60])
        expect(browser.canvas.setPointerCapture).toHaveBeenCalledWith(1)
        move(4, [130, 40])
        move(5, [150, 70])
        // The middle button is released while the left one stays down.
        move(1, [170, 90])
        move(4, [200, 100])
        browser.flushFrame()
        expect(worldToScreen(lastView(), grabbed)).toEqual({ x: 140, y: 50 })

        press(1, [0, 0])
        browser.dispatch('pointerup', { pointerId: 1 })
        move(4, [50, 50])
        browser.flushFrame()
        expect(drawGrid).toHaveBeenCalledTimes(2)
        app.unmount()
    })

    it('moves the crosshair on the overlay only and reports the exact world point under it', () => {
        const browser = viewportBrowser()
        const onCursor = vi.fn()
        const app = mountViewport(browser, { onCursor })
        const hover = (clientX: number, clientY: number) =>
            browser.dispatch('pointermove', { pointerId: 1, clientX, clientY })

        browser.flushFrame()
        expect(browser.overlay).toMatchObject({ width: 440, height: 280 })
        hover(70.25, 50.5)
        hover(80.125, 60.5)
        browser.flushFrame()
        expect(drawGrid).toHaveBeenCalledTimes(1)
        expect(drawCrosshair).toHaveBeenCalledTimes(1)
        expect(drawCrosshair).toHaveBeenLastCalledWith(browser.overlayContext, {
            point: { x: 70.125, y: 40.5 },
            width: 220,
            height: 140,
        })
        expect(onCursor).toHaveBeenCalledTimes(1)
        expect(onCursor).toHaveBeenLastCalledWith({ x: -39.875, y: 29.5 })
        browser.setDensity(1)
        browser.flushFrame()
        expect(drawCrosshair).toHaveBeenCalledTimes(2)
        expect(onCursor).toHaveBeenCalledTimes(1)

        browser.dispatch('pointerleave', {})
        browser.flushFrame()
        expect(browser.overlayContext.clearRect).toHaveBeenCalledTimes(4)
        expect(drawCrosshair).toHaveBeenCalledTimes(2)
        expect(drawGrid).toHaveBeenCalledTimes(2)
        expect(onCursor).toHaveBeenCalledTimes(1)
        app.unmount()
    })

    it('reports a left click as a world point with a 5-pixel tolerance, and nothing for other buttons', () => {
        const browser = viewportBrowser()
        const onPick = vi.fn()
        const app = mountViewport(browser, { onPick })
        const press = (button: number) =>
            browser.dispatch('pointerdown', {
                button,
                pointerId: 1,
                clientX: 70.5,
                clientY: 50.25,
            })

        browser.flushFrame()
        press(0)
        press(1)
        press(2)
        expect(onPick).toHaveBeenCalledTimes(1)
        expect(onPick).toHaveBeenLastCalledWith({
            point: { x: -49.5, y: 39.75 },
            tolerance: 5,
        })

        browser.dispatch('wheel', {
            deltaMode: 0,
            deltaY: -100,
            clientX: 70.5,
            clientY: 50.25,
            preventDefault: vi.fn(),
        })
        browser.flushFrame()
        press(0)
        expect(lastView().scale).toBe(1.2)
        expect(onPick).toHaveBeenLastCalledWith({
            point: { x: -49.5, y: 39.75 },
            tolerance: 5 / 1.2,
        })
        app.unmount()
    })

    it('draws the scene content in view under the grid, the selected curves over it, and the preview at the pointer on the overlay', async () => {
        const browser = viewportBrowser()
        const committed: InkedCurve[] = [
            {
                curve: createLine({ x: 0, y: 0 }, { x: 5, y: 5 }),
                color: '#ff0000',
            },
        ]
        const preview = vi.fn((pointer: Vector2): readonly Curve[] => [
            createLine({ x: 0, y: 0 }, pointer),
        ])
        const selected = [committed[0]!.curve]
        const content = vi.fn((): SceneContent => ({
            curves: committed,
            selected,
        }))
        const scene = shallowRef<Scene>({ ...emptyScene, content, preview })
        const app = mountViewport(browser, { scene })

        browser.flushFrame()
        // The 220 × 140 view at 1 pixel per unit, grown by 3 pixels.
        expect(content).toHaveBeenCalledExactlyOnceWith({
            min: { x: -113, y: -73 },
            max: { x: 113, y: 73 },
        })
        expect(drawInkedCurves).toHaveBeenCalledExactlyOnceWith(
            browser.context,
            { view: lastView(), curves: committed },
        )
        expect(drawCurves).toHaveBeenCalledExactlyOnceWith(browser.context, {
            view: lastView(),
            curves: selected,
            color: '#5aa7ff',
            width: 3,
        })

        browser.dispatch('pointermove', {
            pointerId: 1,
            clientX: 120,
            clientY: 60,
        })
        browser.flushFrame()
        expect(drawGrid).toHaveBeenCalledTimes(1)
        expect(content).toHaveBeenCalledTimes(1)
        expect(preview).toHaveBeenLastCalledWith({ x: 0, y: 30 })
        expect(drawCurves).toHaveBeenLastCalledWith(browser.overlayContext, {
            view: lastView(),
            curves: [createLine({ x: 0, y: 0 }, { x: 0, y: 30 })],
            color: expect.any(String),
        })

        const next: InkedCurve[] = [
            ...committed,
            {
                curve: createLine({ x: 5, y: 5 }, { x: 9, y: 1 }),
                color: '#00ff00',
            },
        ]

        scene.value = {
            ...emptyScene,
            content: () => ({ curves: next, selected: [] }),
        }
        await nextTick()
        browser.flushFrame()
        expect(drawGrid).toHaveBeenCalledTimes(2)
        expect(drawInkedCurves).toHaveBeenLastCalledWith(browser.context, {
            view: lastView(),
            curves: next,
        })
        expect(drawCurves).toHaveBeenLastCalledWith(browser.overlayContext, {
            view: lastView(),
            curves: [],
            color: expect.any(String),
        })
        expect(drawCrosshair).toHaveBeenCalledTimes(2)
        expect(drawSnapMarker).not.toHaveBeenCalled()
        app.unmount()
    })

    it('snaps the preview, the marker of its kind and a click to the point the scene gives within 10 pixels', () => {
        const browser = viewportBrowser()
        const onPick = vi.fn()
        const target = { x: 3, y: 4 }
        const snap = vi.fn((): SnapPoint | undefined => ({
            kind: 'endpoint',
            point: target,
        }))
        const preview = vi.fn((): readonly Curve[] => [])
        const app = mountViewport(browser, {
            onPick,
            scene: shallowRef<Scene>({ ...emptyScene, preview, snap }),
        })

        browser.flushFrame()
        browser.dispatch('pointermove', {
            pointerId: 1,
            clientX: 120,
            clientY: 60,
        })
        browser.flushFrame()
        expect(snap).toHaveBeenLastCalledWith({
            point: { x: 0, y: 30 },
            tolerance: 10,
        })
        expect(preview).toHaveBeenLastCalledWith(target)
        expect(drawSnapMarker).toHaveBeenCalledTimes(1)
        expect(drawSnapMarker).toHaveBeenLastCalledWith(
            browser.overlayContext,
            { kind: 'endpoint', point: worldToScreen(lastView(), target) },
        )

        browser.dispatch('wheel', {
            deltaMode: 0,
            deltaY: -100,
            clientX: 70.5,
            clientY: 50.25,
            preventDefault: vi.fn(),
        })
        browser.dispatch('pointerdown', {
            button: 0,
            pointerId: 1,
            clientX: 70.5,
            clientY: 50.25,
        })
        expect(snap).toHaveBeenLastCalledWith({
            point: { x: -49.5, y: 39.75 },
            tolerance: 10 / 1.2,
        })
        expect(onPick).toHaveBeenLastCalledWith({
            point: target,
            tolerance: 5 / 1.2,
        })
        app.unmount()
    })

    it('constrains the preview and a click, but not the crosshair, the cursor or a snapped point', () => {
        const browser = viewportBrowser()
        const onPick = vi.fn()
        const onCursor = vi.fn()
        const target = { x: 3, y: 4 }
        const snap = vi.fn((): SnapPoint | undefined => undefined)
        const preview = vi.fn((): readonly Curve[] => [])
        const constrain = ({ x }: Vector2) => ({ x, y: 7 })
        const at = { button: 0, pointerId: 1, clientX: 120, clientY: 60 }
        const app = mountViewport(browser, {
            onPick,
            onCursor,
            scene: shallowRef<Scene>({
                ...emptyScene,
                preview,
                snap,
                constrain,
            }),
        })

        browser.flushFrame()
        browser.dispatch('pointermove', at)
        browser.flushFrame()
        browser.dispatch('pointerdown', at)
        expect(snap.mock.calls).toEqual([
            [{ point: { x: 0, y: 30 }, tolerance: 10 }],
            [{ point: { x: 0, y: 30 }, tolerance: 10 }],
        ])
        expect(preview).toHaveBeenLastCalledWith({ x: 0, y: 7 })
        expect(onPick).toHaveBeenLastCalledWith({
            point: { x: 0, y: 7 },
            tolerance: 5,
        })
        expect(onCursor).toHaveBeenLastCalledWith({ x: 0, y: 30 })
        expect(drawCrosshair).toHaveBeenLastCalledWith(
            browser.overlayContext,
            expect.objectContaining({ point: { x: 110, y: 40 } }),
        )

        snap.mockReturnValue({ kind: 'endpoint', point: target })
        browser.dispatch('pointermove', { ...at, clientX: 121 })
        browser.flushFrame()
        browser.dispatch('pointerdown', at)
        expect(preview).toHaveBeenLastCalledWith(target)
        expect(onPick).toHaveBeenLastCalledWith({
            point: target,
            tolerance: 5,
        })
        app.unmount()
    })

    it('aims where a click would land, or nowhere while the pointer is outside', () => {
        const browser = viewportBrowser()
        const viewport = ref<ExposedViewport>()
        const onPick = vi.fn()
        const target = { x: 3, y: 4 }
        const snap = vi.fn((): SnapPoint | undefined => undefined)
        const constrain = ({ x }: Vector2) => ({ x, y: 7 })
        const at = { button: 0, pointerId: 1, clientX: 125, clientY: 60 }
        const app = mountViewport(browser, {
            viewport,
            onPick,
            scene: shallowRef<Scene>({ ...emptyScene, snap, constrain }),
        })
        const clicked = () => {
            browser.dispatch('pointerdown', at)

            return (onPick.mock.lastCall![0] as { point: Vector2 }).point
        }

        browser.flushFrame()
        expect(viewport.value!.aim()).toBeUndefined()

        browser.dispatch('pointermove', at)
        expect(viewport.value!.aim()).toEqual({ x: 5, y: 7 })
        expect(viewport.value!.aim()).toEqual(clicked())

        snap.mockReturnValue({ kind: 'endpoint', point: target })
        expect(viewport.value!.aim()).toEqual(target)
        expect(viewport.value!.aim()).toEqual(clicked())

        browser.dispatch('pointerleave', {})
        expect(viewport.value!.aim()).toBeUndefined()
        app.unmount()
    })

    it('fits the visible extents with a 24-pixel margin, or returns to the initial view when nothing is visible', async () => {
        const browser = viewportBrowser()
        const viewport = ref<ExposedViewport>()
        const bounds = { min: { x: 0, y: 0 }, max: { x: 86, y: 23 } }
        const scene = shallowRef<Scene>({
            ...emptyScene,
            extents: () => bounds,
        })
        const app = mountViewport(browser, { scene, viewport })

        browser.flushFrame()
        viewport.value!.zoomExtents()
        browser.flushFrame()
        expect(lastView()).toMatchObject({
            center: { x: 43, y: 11.5 },
            scale: 2,
        })

        scene.value = emptyScene
        await nextTick()
        viewport.value!.zoomExtents()
        browser.flushFrame()
        expect(lastView()).toMatchObject(INITIAL_CAMERA)
        app.unmount()
    })

    it('fits the visible extents on a middle-button double-click only', () => {
        const browser = viewportBrowser()
        const bounds = { min: { x: 0, y: 0 }, max: { x: 86, y: 23 } }
        const scene = shallowRef<Scene>({
            ...emptyScene,
            extents: () => bounds,
        })
        const app = mountViewport(browser, { scene })
        const press = (timeStamp: number, clientX = 70) => {
            browser.dispatch('pointerdown', {
                button: 1,
                buttons: 4,
                pointerId: 1,
                clientX,
                clientY: 50,
                timeStamp,
            })
            browser.dispatch('pointerup', { pointerId: 1 })
            browser.flushFrame()
        }

        browser.flushFrame()
        press(1000)
        press(1501)
        expect(lastView().scale).toBe(1)

        press(1800, 75)
        expect(lastView().scale).toBe(1)

        press(2300, 72)
        expect(lastView().scale).toBe(2)

        browser.dispatch('wheel', {
            deltaMode: 0,
            deltaY: -100,
            clientX: 70,
            clientY: 50,
            preventDefault: vi.fn(),
        })
        press(2600, 72)
        expect(lastView().scale).toBe(2.4)
        app.unmount()
    })

    it('moves the preview with the drawing when the view zooms', () => {
        const browser = viewportBrowser()
        const preview = vi.fn((): readonly Curve[] => [])
        const app = mountViewport(browser, {
            scene: shallowRef<Scene>({ ...emptyScene, preview }),
        })

        browser.flushFrame()
        browser.dispatch('pointermove', {
            pointerId: 1,
            clientX: 120,
            clientY: 60,
        })
        browser.flushFrame()
        browser.dispatch('wheel', {
            deltaMode: 0,
            deltaY: -100,
            clientX: 70,
            clientY: 50,
            preventDefault: vi.fn(),
        })
        browser.flushFrame()
        expect(preview).toHaveBeenCalledTimes(2)
        expect(preview).toHaveBeenLastCalledWith(
            screenToWorld(lastView(), { x: 110, y: 40 }),
        )
        app.unmount()
    })

    it('releases observers, density listeners and pending frames after each of 20 mounts', () => {
        const browser = viewportBrowser()

        for (let cycle = 0; cycle < 20; cycle++) {
            const app = mountViewport(browser)

            expect(browser.observers.size).toBe(1)
            expect(browser.listenerCount()).toBe(1)
            expect(browser.inputCount()).toBe(6)

            if (cycle % 2 === 0) {
                browser.flushFrame()
                browser.setSize(250 + cycle, 140)
            }

            expect(browser.frames.size).toBe(1)

            const [oldFrame] = browser.frames.values()
            const [oldResize] = browser.observers.values()

            app.unmount()
            oldResize!()
            oldFrame!(0)
            expect(browser.observers.size).toBe(0)
            expect(browser.listenerCount()).toBe(0)
            expect(browser.inputCount()).toBe(0)
            expect(browser.frames.size).toBe(0)
            browser.flushFrame()
        }

        expect(drawGrid).toHaveBeenCalledTimes(10)
    })
})
