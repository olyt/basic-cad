import { expect, test, type Page } from '@playwright/test'
import { type Curve } from '../../src/geometry/curve'
import { type TestHook } from '../../src/ui/test-hook'
import { typeLine } from './typing'

/** The curves in the app's drawing, read through its test hook. */
function drawnCurves(page: Page): Promise<Curve[]> {
    return page.evaluate(() => {
        const hook: TestHook | undefined = window.basicCad

        if (hook === undefined) {
            throw new Error('No test hook; run against the dev server.')
        }

        return hook.drawing().entities.map(({ geometry }) => geometry)
    })
}

test('draws a typed line and undoes it', async ({ page }) => {
    await page.goto('/')
    await typeLine(page)

    expect(await drawnCurves(page)).toEqual([
        { type: 'line', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
    ])

    await page.keyboard.press('ControlOrMeta+Z')
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

    expect(await drawnCurves(page)).toEqual([])
})
