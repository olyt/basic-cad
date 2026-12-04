import { subtract, type Vector2 } from '../geometry/vector'
import { drawGrid } from './grid'
import { INITIAL_CAMERA, panBy, zoomAt, type Camera } from './view-transform'

const MIDDLE_BUTTON = 1
const MIDDLE_BUTTON_MASK = 4
const WHEEL_LINE_PIXELS = 16
const WHEEL_NOTCH = { pixels: 100, zoom: 1.2 }

interface Pan {
    readonly pointerId: number
    readonly last: Vector2
}

/** The pointer's position in page CSS pixels. */
function clientPoint(event: MouseEvent): Vector2 {
    return { x: event.clientX, y: event.clientY }
}

/** Wheel distance in CSS pixels, whether the browser counts pixels, lines or pages. */
function wheelPixels(event: WheelEvent, pageHeight: number): number {
    const units = [1, WHEEL_LINE_PIXELS, pageHeight]

    return event.deltaY * (units[event.deltaMode] ?? 1)
}

export class ViewportEngine {
    private readonly canvas: HTMLCanvasElement
    private readonly observer: ResizeObserver
    private readonly input = new AbortController()
    private resolution: MediaQueryList
    private frame: number | undefined
    private lastSize?: { width: number; height: number }
    private camera: Camera = INITIAL_CAMERA
    private drawnCamera?: Camera
    private pan?: Pan
    private disposed = false

    constructor(canvas: HTMLCanvasElement) {
        const { signal } = this.input

        this.canvas = canvas
        this.observer = new ResizeObserver(this.scheduleDraw)
        this.resolution = this.watchResolution()
        this.observer.observe(canvas)
        canvas.addEventListener('wheel', this.onWheel, {
            passive: false,
            signal,
        })
        canvas.addEventListener('pointerdown', this.onPointerDown, { signal })
        canvas.addEventListener('pointermove', this.onPointerMove, { signal })
        canvas.addEventListener('pointerup', this.endPan, { signal })
        canvas.addEventListener('pointercancel', this.endPan, { signal })
        this.scheduleDraw()
    }

    private readonly onWheel = (event: WheelEvent) => {
        // Also keeps the browser from zooming the page on a pinch or swiping back.
        event.preventDefault()

        if (event.deltaY === 0) {
            return
        }

        const bounds = this.canvas.getBoundingClientRect()
        const anchor = subtract(clientPoint(event), {
            x: bounds.left,
            y: bounds.top,
        })
        const notches = wheelPixels(event, bounds.height) / WHEEL_NOTCH.pixels
        const view = {
            ...this.camera,
            width: bounds.width,
            height: bounds.height,
        }

        this.moveCamera(
            zoomAt(view, { anchor, factor: WHEEL_NOTCH.zoom ** -notches }),
        )
    }

    private readonly onPointerDown = (event: PointerEvent) => {
        if (event.button !== MIDDLE_BUTTON) {
            return
        }

        this.canvas.setPointerCapture(event.pointerId)
        this.pan = { pointerId: event.pointerId, last: clientPoint(event) }
    }

    private readonly onPointerMove = (event: PointerEvent) => {
        const { pan } = this

        if (pan?.pointerId !== event.pointerId) {
            return
        }

        // Another button can keep the pointer down after the middle one is released.
        const middleHeld = (event.buttons & MIDDLE_BUTTON_MASK) !== 0

        if (!middleHeld) {
            this.pan = undefined

            return
        }

        const position = clientPoint(event)

        this.pan = { ...pan, last: position }
        this.moveCamera(panBy(this.camera, subtract(position, pan.last)))
    }

    private readonly endPan = (event: PointerEvent) => {
        if (this.pan?.pointerId === event.pointerId) {
            this.pan = undefined
        }
    }

    /** Shows the drawing through a new camera on the next frame. */
    private moveCamera(camera: Camera): void {
        this.camera = camera
        this.scheduleDraw()
    }

    private watchResolution(): MediaQueryList {
        const query = window.matchMedia(
            `(resolution: ${window.devicePixelRatio}dppx)`,
        )

        query.addEventListener('change', this.onResolutionChange)

        return query
    }

    private readonly onResolutionChange = () => {
        if (this.disposed) {
            return
        }

        this.resolution.removeEventListener('change', this.onResolutionChange)
        this.resolution = this.watchResolution()
        this.scheduleDraw()
    }

    private readonly scheduleDraw = () => {
        if (!this.disposed && this.frame === undefined) {
            this.frame = window.requestAnimationFrame(this.draw)
        }
    }

    private readonly draw = () => {
        this.frame = undefined

        if (this.disposed) {
            return
        }

        const { canvas } = this
        const { width, height } = canvas.getBoundingClientRect()
        const pixelWidth = Math.round(width * window.devicePixelRatio)
        const pixelHeight = Math.round(height * window.devicePixelRatio)
        const sameLayout =
            this.lastSize?.width === width && this.lastSize.height === height
        const sameBitmap =
            canvas.width === pixelWidth && canvas.height === pixelHeight
        const unchanged =
            sameLayout && sameBitmap && this.camera === this.drawnCamera

        if (unchanged) {
            return
        }

        this.lastSize = { width, height }
        this.drawnCamera = this.camera

        // Setting either dimension clears the bitmap and resets the context.
        if (canvas.width !== pixelWidth) {
            canvas.width = pixelWidth
        }

        if (canvas.height !== pixelHeight) {
            canvas.height = pixelHeight
        }

        if (pixelWidth === 0 || pixelHeight === 0) {
            return
        }

        const context = canvas.getContext('2d')

        if (context) {
            context.setTransform(
                pixelWidth / width,
                0,
                0,
                pixelHeight / height,
                0,
                0,
            )
            context.clearRect(0, 0, width, height)
            drawGrid(context, { ...this.camera, ...this.lastSize })
        }
    }

    dispose(): void {
        this.disposed = true
        this.observer.disconnect()
        this.input.abort()
        this.resolution.removeEventListener('change', this.onResolutionChange)

        if (this.frame !== undefined) {
            window.cancelAnimationFrame(this.frame)
            this.frame = undefined
        }
    }
}
