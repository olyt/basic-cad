import { subtract, type Vector2 } from '../geometry/vector'
import { drawCrosshair } from './crosshair'
import { drawGrid } from './grid'
import {
    INITIAL_CAMERA,
    panBy,
    screenToWorld,
    zoomAt,
    type Camera,
    type View,
} from './view-transform'

const MIDDLE_BUTTON = 1
const MIDDLE_BUTTON_MASK = 4
const WHEEL_LINE_PIXELS = 16
const WHEEL_NOTCH = { pixels: 100, zoom: 1.2 }

/** The drawing canvas, and the overlay canvas stacked on it for the crosshair. */
export interface ViewportLayers {
    readonly drawing: HTMLCanvasElement
    readonly overlay: HTMLCanvasElement
}

interface Pan {
    readonly pointerId: number
    readonly last: Vector2
}

interface LayerSize {
    readonly width: number
    readonly height: number
    readonly bitmap: { readonly width: number; readonly height: number }
}

/** The pointer's position in page CSS pixels. */
function clientPoint(event: MouseEvent): Vector2 {
    return { x: event.clientX, y: event.clientY }
}

/** The pointer's position in CSS pixels from the canvas's top left. */
function canvasPoint(event: MouseEvent, bounds: DOMRect): Vector2 {
    return subtract(clientPoint(event), { x: bounds.left, y: bounds.top })
}

/** Wheel distance in CSS pixels, whether the browser counts pixels, lines or pages. */
function wheelPixels(event: WheelEvent, pageHeight: number): number {
    const units = [1, WHEEL_LINE_PIXELS, pageHeight]

    return event.deltaY * (units[event.deltaMode] ?? 1)
}

/** Sizes a layer's bitmap for the display and returns its cleared context in CSS pixels, if there is anything to draw on. */
function clearedLayer(
    canvas: HTMLCanvasElement,
    { width, height, bitmap }: LayerSize,
): CanvasRenderingContext2D | undefined {
    // Setting either dimension clears the bitmap and resets the context.
    if (canvas.width !== bitmap.width) {
        canvas.width = bitmap.width
    }

    if (canvas.height !== bitmap.height) {
        canvas.height = bitmap.height
    }

    const empty = bitmap.width === 0 || bitmap.height === 0
    const context = empty ? null : canvas.getContext('2d')

    if (!context) {
        return undefined
    }

    context.setTransform(
        bitmap.width / width,
        0,
        0,
        bitmap.height / height,
        0,
        0,
    )
    context.clearRect(0, 0, width, height)

    return context
}

export class ViewportEngine {
    private readonly canvas: HTMLCanvasElement
    private readonly overlay: HTMLCanvasElement
    private readonly onCursor: (point: Vector2) => void
    private readonly observer: ResizeObserver
    private readonly input = new AbortController()
    private resolution: MediaQueryList
    private frame: number | undefined
    private lastSize?: { width: number; height: number }
    private camera: Camera = INITIAL_CAMERA
    private drawnCamera?: Camera
    private pointer?: Vector2
    private drawnPointer?: Vector2
    private reportedCursor?: Vector2
    private pan?: Pan
    private disposed = false

    constructor(layers: ViewportLayers, onCursor: (point: Vector2) => void) {
        const canvas = layers.drawing
        const { signal } = this.input

        this.canvas = canvas
        this.overlay = layers.overlay
        this.onCursor = onCursor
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
        canvas.addEventListener('pointerleave', this.onPointerLeave, {
            signal,
        })
        this.scheduleDraw()
    }

    private readonly onWheel = (event: WheelEvent) => {
        // Also keeps the browser from zooming the page on a pinch or swiping back.
        event.preventDefault()

        if (event.deltaY === 0) {
            return
        }

        const bounds = this.canvas.getBoundingClientRect()
        const anchor = canvasPoint(event, bounds)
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
        this.pointer = canvasPoint(event, this.canvas.getBoundingClientRect())
        this.scheduleDraw()
        this.continuePan(event)
    }

    private readonly onPointerLeave = () => {
        this.pointer = undefined
        this.scheduleDraw()
    }

    /** Moves the drawing with the pointer while the middle button drags it. */
    private continuePan(event: PointerEvent): void {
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

        const { width, height } = this.canvas.getBoundingClientRect()
        const bitmap = {
            width: Math.round(width * window.devicePixelRatio),
            height: Math.round(height * window.devicePixelRatio),
        }
        const sameLayout =
            this.lastSize?.width === width && this.lastSize.height === height
        const sameBitmap =
            this.canvas.width === bitmap.width &&
            this.canvas.height === bitmap.height
        const resized = !(sameLayout && sameBitmap)
        const size = { width, height, bitmap }

        this.lastSize = { width, height }

        if (resized || this.camera !== this.drawnCamera) {
            this.drawDrawing(size)
        }

        if (resized || this.pointer !== this.drawnPointer) {
            this.drawOverlay(size)
        }

        this.reportCursor({ ...this.camera, width, height })
    }

    /** Redraws the grid and axes through the current camera. */
    private drawDrawing(size: LayerSize): void {
        const context = clearedLayer(this.canvas, size)

        this.drawnCamera = this.camera

        if (context) {
            drawGrid(context, {
                ...this.camera,
                width: size.width,
                height: size.height,
            })
        }
    }

    /** Redraws the crosshair, or clears it once the pointer has left. */
    private drawOverlay(size: LayerSize): void {
        const context = clearedLayer(this.overlay, size)
        const { pointer } = this

        this.drawnPointer = pointer

        if (context && pointer) {
            drawCrosshair(context, {
                point: pointer,
                width: size.width,
                height: size.height,
            })
        }
    }

    /** Tells the UI the exact world point under the pointer whenever it changes. */
    private reportCursor(view: View): void {
        if (this.pointer === undefined) {
            return
        }

        const cursor = screenToWorld(view, this.pointer)
        const last = this.reportedCursor
        const same = cursor.x === last?.x && cursor.y === last.y

        if (!same) {
            this.reportedCursor = cursor
            this.onCursor(cursor)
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
