import { type BoundingBox } from '../geometry/queries/bounds'
import { type Curve } from '../geometry/curves/curve'
import { distance, subtract, type Vector2 } from '../geometry/math/vector'
import { drawCrosshair } from './crosshair'
import { drawCurves, drawInkedCurves, type InkedCurve } from './curves'
import { drawGrid } from './grid'
import { type WorldPick } from './hit-test'
import { type SnapPoint } from './snap'
import { drawSnapMarker } from './snap-marker'
import {
    fitBounds,
    INITIAL_CAMERA,
    panBy,
    screenToWorld,
    worldToScreen,
    zoomAt,
    type Camera,
    type View,
    viewBounds,
    type ViewportSize,
} from './view-transform'

const LEFT_BUTTON = 0
const MIDDLE_BUTTON = 1
const MIDDLE_BUTTON_MASK = 4
const WHEEL_LINE_PIXELS = 16
const WHEEL_NOTCH = { pixels: 100, zoom: 1.2 }
const PREVIEW_COLOR = '#7fb4e6'
const SELECTION = { color: '#5aa7ff', width: 3 }
// Strokes reach past their curves, so curves just outside the view can still show.
const VIEW_MARGIN_PIXELS = SELECTION.width
const PICK_TOLERANCE_PIXELS = 5
const SNAP_TOLERANCE_PIXELS = 10
const EXTENTS_MARGIN_PIXELS = 24
const DOUBLE_CLICK = { milliseconds: 500, pixels: 4 }

/** The drawing canvas, and the overlay canvas stacked on it for the crosshair. */
export interface ViewportLayers {
    readonly drawing: HTMLCanvasElement
    readonly overlay: HTMLCanvasElement
}

/** What the drawing layer shows of a world box: the curves in their colors, and the selected ones to highlight over them. */
export interface SceneContent {
    readonly curves: readonly InkedCurve[]
    readonly selected: readonly Curve[]
}

/** What the viewport draws: the content in view, and the preview that follows the pointer's world position. `snap` gives the exact point a pick near the pointer snaps to and its kind, if any; `constrain` gives the point a pointer that snaps to nothing counts as, such as on an ortho axis; `extents` gives the box around everything visible, if anything is. */
export interface Scene {
    readonly content: (bounds: BoundingBox) => SceneContent
    readonly preview: (pointer: Vector2) => readonly Curve[]
    readonly snap: (pick: WorldPick) => SnapPoint | undefined
    readonly constrain: (point: Vector2) => Vector2
    readonly extents: () => BoundingBox | undefined
}

/** Callbacks in world units: the point under the pointer, and a left click with its hit tolerance. */
export interface ViewportHandlers {
    readonly onCursor: (point: Vector2) => void
    readonly onPick: (pick: WorldPick) => void
}

const EMPTY_SCENE: Scene = {
    content: () => ({ curves: [], selected: [] }),
    preview: () => [],
    snap: () => undefined,
    constrain: (point) => point,
    extents: () => undefined,
}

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

/** When and where, in page CSS pixels, a button went down. */
interface Press {
    readonly time: number
    readonly point: Vector2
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

/** Where a world point snaps to in the scene, within a few pixels at the view's zoom, if anywhere. */
function snapTarget(
    scene: Scene,
    { view, point }: { view: View; point: Vector2 },
): SnapPoint | undefined {
    return scene.snap({ point, tolerance: SNAP_TOLERANCE_PIXELS / view.scale })
}

/** The point a pointer at a world point gives: the one it snaps to, or else the one the scene constrains it to. */
function aimedPoint(scene: Scene, at: { view: View; point: Vector2 }): Vector2 {
    return snapTarget(scene, at)?.point ?? scene.constrain(at.point)
}

/** Whether the second press follows the first quickly and in about the same place. */
function isDoubleClick(first: Press | undefined, second: Press): boolean {
    if (first === undefined) {
        return false
    }

    const quick = second.time - first.time <= DOUBLE_CLICK.milliseconds
    const still = distance(first.point, second.point) <= DOUBLE_CLICK.pixels

    return quick && still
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
    private middlePress?: Press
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
            this.countMiddleClick(event)
        }
    }

    /** Fits the drawing when the middle button goes down twice quickly in about the same place. */
    private countMiddleClick(event: PointerEvent): void {
        const press = { time: event.timeStamp, point: clientPoint(event) }
        const double = isDoubleClick(this.middlePress, press)

        this.middlePress = double ? undefined : press

        if (double) {
            this.zoomExtents()
        }
    }

    /** The world point a left click at the pointer would report, or undefined while the pointer is outside the viewport. */
    aim(): Vector2 | undefined {
        if (this.pointer === undefined) {
            return undefined
        }

        const bounds = this.canvas.getBoundingClientRect()
        const view = viewThrough(this.camera, bounds)

        return aimedPoint(this.scene, {
            view,
            point: screenToWorld(view, this.pointer),
        })
    }

    /** Reports the world point of a left click, snapped or constrained by the scene, and how far from it a few pixels reach. */
    private pickPoint(event: PointerEvent): void {
        const bounds = this.canvas.getBoundingClientRect()
        const view = viewThrough(this.camera, bounds)
        const point = screenToWorld(view, canvasPoint(event, bounds))

        this.handlers.onPick({
            point: aimedPoint(this.scene, { view, point }),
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

    /** Fits everything visible in the viewport with a margin, or shows the initial view when nothing is. */
    zoomExtents(): void {
        const bounds = this.scene.extents()
        const size = this.canvas.getBoundingClientRect()
        const margin = EXTENTS_MARGIN_PIXELS

        this.moveCamera(
            bounds === undefined
                ? INITIAL_CAMERA
                : fitBounds(size, { bounds, margin }),
        )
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

    /** Redraws the grid, the axes and the drawing's curves in view, with the selected ones highlighted. */
    private drawDrawing(size: LayerSize, frame: Frame): void {
        const context = clearedLayer(this.canvas, size)

        this.drawingFrame = frame

        if (!context) {
            return
        }

        const view = viewThrough(frame.camera, size)
        const { curves, selected } = frame.scene.content(
            viewBounds(view, VIEW_MARGIN_PIXELS),
        )

        drawGrid(context, view)
        drawInkedCurves(context, { view, curves })
        drawCurves(context, {
            view,
            curves: selected,
            ...SELECTION,
        })
    }

    /** Redraws the preview, the snap marker and the crosshair, or clears them once the pointer has left. */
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
        const point = screenToWorld(view, pointer)
        const snapped = snapTarget(frame.scene, { view, point })

        drawCurves(context, {
            view,
            curves: frame.scene.preview(
                snapped?.point ?? frame.scene.constrain(point),
            ),
            color: PREVIEW_COLOR,
        })

        if (snapped !== undefined) {
            drawSnapMarker(context, {
                kind: snapped.kind,
                point: worldToScreen(view, snapped.point),
            })
        }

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
