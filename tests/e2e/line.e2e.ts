import { expect, test, type Page } from '@playwright/test'
import { type Curve } from '../../src/geometry/curves/curve'
import { currentDrawing } from './helpers/drawing'
import { typeLine } from './helpers/typing'

/** The curves in the app's drawing. */
async function drawnCurves(page: Page): Promise<Curve[]> {
    const { entities } = await currentDrawing(page)

    return entities.map(({ geometry }) => geometry)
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
