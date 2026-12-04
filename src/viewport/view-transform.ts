import { type Vector2 } from '../geometry/vector'

/** The world point at the viewport's center, and how many CSS pixels one drawing unit spans. */
export interface Camera {
    readonly center: Vector2
    readonly scale: number
}

/** The viewport's layout size in CSS pixels. */
export interface ViewportSize {
    readonly width: number
    readonly height: number
}

export type View = Camera & ViewportSize

/** How much to zoom, and the screen point that must stay over the same world point. */
export interface Zoom {
    readonly anchor: Vector2
    readonly factor: number
}

export const INITIAL_CAMERA: Camera = { center: { x: 0, y: 0 }, scale: 1 }

const MIN_SCALE = 1e-12
const MAX_SCALE = 1e9

/** Screen position, in CSS pixels from the top left, of a world point; world Y points up. */
export function worldToScreen(view: View, point: Vector2): Vector2 {
    return {
        x: view.width / 2 + (point.x - view.center.x) * view.scale,
        y: view.height / 2 - (point.y - view.center.y) * view.scale,
    }
}

/** World point under a screen position. */
export function screenToWorld(view: View, point: Vector2): Vector2 {
    return {
        x: view.center.x + (point.x - view.width / 2) / view.scale,
        y: view.center.y - (point.y - view.height / 2) / view.scale,
    }
}

/** Moves the camera so the drawing follows a pointer dragged by the screen offset. */
export function panBy(camera: Camera, offset: Vector2): Camera {
    return {
        center: {
            x: camera.center.x - offset.x / camera.scale,
            y: camera.center.y + offset.y / camera.scale,
        },
        scale: camera.scale,
    }
}

/** Zooms by the factor within the zoom limits, keeping the world point under the anchor in place. */
export function zoomAt(view: View, { anchor, factor }: Zoom): Camera {
    const fixed = screenToWorld(view, anchor)
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor))
    const fromCenter = {
        x: anchor.x - view.width / 2,
        y: anchor.y - view.height / 2,
    }

    return panBy({ center: fixed, scale }, fromCenter)
}
