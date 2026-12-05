import { type Curve } from '../geometry/curve'
import { subtract, type Vector2 } from '../geometry/vector'
import { drawCrosshair } from './crosshair'
import { drawCurves } from './curves'
import { drawGrid } from './grid'
import { type WorldPick } from './hit-test'
import {
    INITIAL_CAMERA,
    panBy,
    screenToWorld,
    zoomAt,
    type Camera,
    type View,
    type ViewportSize,
} from './view-transform'

const LEFT_BUTTON = 0
const MIDDLE_BUTTON = 1
const MIDDLE_BUTTON_MASK = 4
const WHEEL_LINE_PIXELS = 16
const WHEEL_NOTCH = { pixels: 100, zoom: 1.2 }
const DRAWING_COLOR = '#f2f6fa'
const PREVIEW_COLOR = '#7fb4e6'
const SELECTION = { color: '#5aa7ff', width: 3 }
const PICK_TOLERANCE_PIXELS = 5

/** The drawing canvas, and the overlay canvas stacked on it for the crosshair. */
export interface ViewportLayers {
    readonly drawing: HTMLCanvasElement
    readonly overlay: HTMLCanvasElement
}

/** What the viewport draws: the drawing's curves, the selected ones highlighted over them, and the preview that follows the pointer's world position. */
export interface Scene {
    readonly curves: readonly Curve[]
    readonly selected: readonly Curve[]
    readonly preview: (pointer: Vector2) => readonly Curve[]
}

/** Callbacks in world units: the point under the pointer, and a left click with its hit tolerance. */
export interface ViewportHandlers {
    readonly onCursor: (point: Vector2) => void
    readonly onPick: (pick: WorldPick) => void
}

const EMPTY_SCENE: Scene = { curves: [], selected: [], preview: () => [] }

/** What a layer was drawn from. */
interface Frame {
    readonly camera: Camera
    readonly scene: Scene
    readonly pointer?: Vector2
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

/** The view of a camera on a viewport of this size. */
function viewThrough(camera: Camera, { width, height }: ViewportSize): View {
    return { ...camera, width, height }
}

/** Whether a layer drawn from `drawn` shows the camera and scene of `frame`. */
function showsDrawing(drawn: Frame | undefined, frame: Frame): boolean {
    return drawn?.camera === frame.camera && drawn.scene === frame.scene
}

/** Whether the overlay drawn from `drawn` also shows the pointer of `frame`. */
function showsOverlay(drawn: Frame | undefined, frame: Frame): boolean {
    return showsDrawing(drawn, frame) && drawn?.pointer === frame.pointer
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
    private readonly handlers: ViewportHandlers
    private readonly observer: ResizeObserver
    private readonly input = new AbortController()
    private resolution: MediaQueryList
    private frame: number | undefined
    private lastSize?: { width: number; height: number }
    private camera: Camera = INITIAL_CAMERA
    private scene = EMPTY_SCENE
    private pointer?: Vector2
    private drawingFrame?: Frame
    private overlayFrame?: Frame
    private reportedCursor?: Vector2
    private pan?: Pan
    private disposed = false

    constructor(layers: ViewportLayers, handlers: ViewportHandlers) {
        const canvas = layers.drawing
        const { signal } = this.input

        this.canvas = canvas
        this.overlay = layers.overlay
        this.handlers = handlers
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
        const view = viewThrough(this.camera, bounds)

        this.moveCamera(
            zoomAt(view, { anchor, factor: WHEEL_NOTCH.zoom ** -notches }),
        )
    }

    private readonly onPointerDown = (event: PointerEvent) => {
        if (event.button === LEFT_BUTTON) {
            this.pickPoint(event)
        }

        if (event.button === MIDDLE_BUTTON) {
            this.startPan(event)
        }
    }

    /** Reports the world point under a left click, and how far from it a few pixels reach. */
    private pickPoint(event: PointerEvent): void {
        const bounds = this.canvas.getBoundingClientRect()
        const view = viewThrough(this.camera, bounds)

        this.handlers.onPick({
            point: screenToWorld(view, canvasPoint(event, bounds)),
            tolerance: PICK_TOLERANCE_PIXELS / view.scale,
        })
    }

    /** Starts dragging the drawing with the middle button. */
    private startPan(event: PointerEvent): void {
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

    /** Draws a new scene on the next frame. */
    show(scene: Scene): void {
        this.scene = scene
        this.scheduleDraw()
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
        const frame = {
            camera: this.camera,
            scene: this.scene,
            pointer: this.pointer,
        }

        this.lastSize = { width, height }

        if (resized || !showsDrawing(this.drawingFrame, frame)) {
            this.drawDrawing(size, frame)
        }

        if (resized || !showsOverlay(this.overlayFrame, frame)) {
            this.drawOverlay(size, frame)
        }

        this.reportCursor(viewThrough(this.camera, size))
    }

    /** Redraws the grid, the axes and the drawing's curves, with the selected ones highlighted. */
    private drawDrawing(size: LayerSize, frame: Frame): void {
        const context = clearedLayer(this.canvas, size)

        this.drawingFrame = frame

        if (!context) {
            return
        }

        const view = viewThrough(frame.camera, size)

        drawGrid(context, view)
        drawCurves(context, {
            view,
            curves: frame.scene.curves,
            color: DRAWING_COLOR,
        })
        drawCurves(context, {
            view,
            curves: frame.scene.selected,
            ...SELECTION,
        })
    }

    /** Redraws the preview and the crosshair, or clears them once the pointer has left. */
    private drawOverlay(size: LayerSize, frame: Frame): void {
        const context = clearedLayer(this.overlay, size)
        const { pointer } = frame

        this.overlayFrame = frame

        if (!context) {
            return
        }

        if (pointer === undefined) {
            return
        }

        const view = viewThrough(frame.camera, size)

        drawCurves(context, {
            view,
            curves: frame.scene.preview(screenToWorld(view, pointer)),
            color: PREVIEW_COLOR,
        })
        drawCrosshair(context, {
            point: pointer,
            width: size.width,
            height: size.height,
        })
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
            this.handlers.onCursor(cursor)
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
