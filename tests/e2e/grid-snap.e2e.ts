import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { enter } from './helpers/typing'

test('grid snap puts clicks on the grid, but not object snaps or typed points', async ({
    page,
}) => {
    await page.goto('/')

    const gridSnap = page.getByRole('button', { name: 'Grid snap' })
    const viewport = page.getByRole('main', { name: 'Drawing viewport' })
    const box = (await viewport.boundingBox())!
    /** Clicks this far right of and above the middle of the viewport, where (0, 0) is. */
    const click = (right: number, up: number) =>
        page.mouse.click(
            box.x + box.width / 2 + right,
            box.y + box.height / 2 - up,
        )

    await expect(gridSnap).toHaveAttribute('aria-pressed', 'false')
    await gridSnap.click()
    await expect(gridSnap).toHaveAttribute('aria-pressed', 'true')

    await enter(page, 'L')
    await click(-152, 53)
    await enter(page, '33,44')
    await click(147, -62)
    await click(34, 43)

    await gridSnap.click()
    await expect(gridSnap).toHaveAttribute('aria-pressed', 'false')
    await click(-84, -76)
    await page.keyboard.press('Enter')

    const { entities } = await currentDrawing(page)

    expect(entities.map(({ geometry }) => geometry)).toMatchObject([
        { start: { x: -150, y: 50 }, end: { x: 33, y: 44 } },
        { start: { x: 33, y: 44 }, end: { x: 150, y: -60 } },
        { start: { x: 150, y: -60 }, end: { x: 33, y: 44 } },
        { end: { x: expect.closeTo(-84, 0), y: expect.closeTo(-76, 0) } },
    ])
})
