import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { enter } from './helpers/typing'

test('a typed distance follows the preview: ortho, a snap point, then the bare pointer', async ({
    page,
}) => {
    await page.goto('/')

    const viewport = page.getByRole('main', { name: 'Drawing viewport' })
    const box = (await viewport.boundingBox())!
    /** Moves the pointer this far right of and above the middle of the viewport, where (0, 0) is. */
    const aim = (right: number, up: number) =>
        page.mouse.move(
            box.x + box.width / 2 + right,
            box.y + box.height / 2 - up,
        )

    await enter(page, 'L')
    await enter(page, '30,40')
    await enter(page, '30,140')
    await page.keyboard.press('Enter')

    await enter(page, 'L')
    await enter(page, '0,0')
    await page.keyboard.press('F8')
    await aim(150, 60)
    await enter(page, '-20')
    await page.keyboard.press('F8')

    await enter(page, '0,0')
    await aim(33, 38)
    await enter(page, '100')

    await aim(-120, 90)
    await enter(page, '25')

    await page.mouse.move(box.x + 100, box.y - 20)
    await enter(page, '25')
    await expect(
        page.getByText('Move the pointer over the drawing'),
    ).toBeVisible()
    await page.keyboard.press('Enter')

    const { entities } = await currentDrawing(page)
    const lines = entities.slice(1).map(({ geometry }) => geometry)

    expect(lines).toMatchObject([
        { start: { x: 0, y: 0 }, end: { x: -20, y: 0 } },
        { start: { x: -20, y: 0 }, end: { x: 0, y: 0 } },
        { start: { x: 0, y: 0 }, end: { x: 60, y: 80 } },
        { start: { x: 60, y: 80 } },
    ])

    const { end } = lines[3] as { end: { x: number; y: number } }

    expect(Math.hypot(end.x - 60, end.y - 80)).toBeCloseTo(25, 9)
    expect(end.x).toBeLessThan(40)
    expect(end.y).toBeGreaterThan(80)
})
