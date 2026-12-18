import { type Page } from '@playwright/test'
import { type DrawingDocument } from '../../../src/document/model/schema'
import { type TestHook } from '../../../src/ui/editor/test-hook'

/** The app's current drawing, read through its test hook. */
export async function currentDrawing(page: Page): Promise<DrawingDocument> {
    const drawing = await page.evaluate(() => {
        const hook: TestHook | undefined = window.basicCad

        return hook?.drawing()
    })

    if (drawing === undefined) {
        throw new Error('No test hook; run against the dev server.')
    }

    return drawing
}
