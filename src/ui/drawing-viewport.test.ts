import { createRenderer } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawGrid } from '../viewport/grid'
import {
    INITIAL_CAMERA,
    screenToWorld,
    worldToScreen,
    type View,
} from '../viewport/view-transform'
import DrawingViewport from './DrawingViewport.vue'

vi.mock('../viewport/grid', () => ({ drawGrid: vi.fn() }))

type Listener = (event: object) => void

/** The view the engine drew last. */
function lastView(): View {
    return vi.mocked(drawGrid).mock.lastCall![1]
}

function mountCanvas(canvas: object) {
    // Vue runs template refs and lifecycle hooks. Only the canvas needs a DOM implementation.
    const renderer = createRenderer<object, object>({
        createElement: (tag) => (tag === 'canvas' ? canvas : {}),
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
    const app = renderer.createApp(DrawingViewport)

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
        const app = mountCanvas(browser.canvas)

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
        const app = mountCanvas(browser.canvas)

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
        const app = mountCanvas(browser.canvas)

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
        const app = mountCanvas(browser.canvas)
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
        const app = mountCanvas(browser.canvas)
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
        expect(browser.canvas.setPointerCapture).not.toHaveBeenCalled()
        expect(browser.frames.size).toBe(0)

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
        expect(browser.frames.size).toBe(0)
        expect(drawGrid).toHaveBeenCalledTimes(2)
        app.unmount()
    })

    it('releases observers, density listeners and pending frames after each of 20 mounts', () => {
        const browser = viewportBrowser()

        for (let cycle = 0; cycle < 20; cycle++) {
            const app = mountCanvas(browser.canvas)

            expect(browser.observers.size).toBe(1)
            expect(browser.listenerCount()).toBe(1)
            expect(browser.inputCount()).toBe(5)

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
