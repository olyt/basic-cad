import { expect, test, type Page } from '@playwright/test'
import { type Curve } from '../../src/geometry/curve'
import { type TestHook } from '../../src/ui/test-hook'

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

/** Types the text on the page and submits it with Enter. */
async function enter(page: Page, text: string): Promise<void> {
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
}

test('draws a typed line and undoes it', async ({ page }) => {
    await page.goto('/')
    await enter(page, 'L')
    await expect(page.getByLabel('Specify first point:')).toBeVisible()
    await enter(page, '0,0')
    await expect(page.getByLabel('Specify next point:')).toBeVisible()
    await enter(page, '@100,0')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()

    expect(await drawnCurves(page)).toEqual([
        { type: 'line', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
    ])

    await page.keyboard.press('ControlOrMeta+Z')
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

    expect(await drawnCurves(page)).toEqual([])
})
