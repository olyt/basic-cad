import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { enter } from './helpers/typing'

test('ortho locks clicks to the axes, but not typed points', async ({
    page,
}) => {
    await page.goto('/')

    const ortho = page.getByRole('button', { name: 'Ortho' })
    const viewport = page.getByRole('main', { name: 'Drawing viewport' })
    const box = (await viewport.boundingBox())!
    /** Clicks this far right of and above the middle of the viewport, where (0, 0) is. */
    const click = (right: number, up: number) =>
        page.mouse.click(
            box.x + box.width / 2 + right,
            box.y + box.height / 2 - up,
        )

    await expect(ortho).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('F8')
    await expect(ortho).toHaveAttribute('aria-pressed', 'true')

    await enter(page, 'L')
    await enter(page, '0,0')
    await click(150, 40)
    await enter(page, '@30,40')

    await ortho.click()
    await expect(ortho).toHaveAttribute('aria-pressed', 'false')
    await click(-120, 100)
    await page.keyboard.press('Enter')

    const { entities } = await currentDrawing(page)
    const [locked, typed, free] = entities.map(({ geometry }) => geometry)
    const corner = { x: expect.closeTo(150, 0), y: 0 }

    expect(locked).toMatchObject({ start: { x: 0, y: 0 }, end: corner })
    expect(typed).toMatchObject({
        start: corner,
        end: { x: expect.closeTo(180, 0), y: 40 },
    })
    expect(free).toMatchObject({
        end: {
            x: expect.closeTo(-120, 0),
            y: expect.closeTo(100, 0),
        },
    })
})
