import { createRenderer } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawGrid } from '../viewport/grid'
import DrawingViewport from './DrawingViewport.vue'

vi.mock('../viewport/grid', () => ({ drawGrid: vi.fn() }))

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
    const css = { width: 220, height: 140 }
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

    it('releases observers, density listeners and pending frames after each of 20 mounts', () => {
        const browser = viewportBrowser()

        for (let cycle = 0; cycle < 20; cycle++) {
            const app = mountCanvas(browser.canvas)

            expect(browser.observers.size).toBe(1)
            expect(browser.listenerCount()).toBe(1)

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
            expect(browser.frames.size).toBe(0)
            browser.flushFrame()
        }

        expect(drawGrid).toHaveBeenCalledTimes(10)
    })
})
