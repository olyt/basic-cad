import { drawGrid } from './grid'

export class ViewportEngine {
    private readonly canvas: HTMLCanvasElement
    private readonly observer: ResizeObserver
    private resolution: MediaQueryList
    private frame: number | undefined
    private lastSize?: { width: number; height: number }
    private disposed = false

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas
        this.observer = new ResizeObserver(this.scheduleDraw)
        this.resolution = this.watchResolution()
        this.observer.observe(canvas)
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

        if (sameLayout && sameBitmap) {
            return
        }

        this.lastSize = { width, height }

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
            drawGrid(context, this.lastSize)
        }
    }

    dispose(): void {
        this.disposed = true
        this.observer.disconnect()
        this.resolution.removeEventListener('change', this.onResolutionChange)

        if (this.frame !== undefined) {
            window.cancelAnimationFrame(this.frame)
            this.frame = undefined
        }
    }
}
