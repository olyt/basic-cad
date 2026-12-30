import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { enter } from './helpers/typing'

test('PLINE draws one closed polyline, taking back a point on the way', async ({
    page,
}) => {
    await page.goto('/')

    const undo = page.getByRole('button', { name: 'Undo' })

    await enter(page, 'PL')
    await enter(page, '0,0')
    await enter(page, '@100,0')
    await enter(page, '@0,45')
    await expect(
        page.getByLabel('Specify next point or [Close/Undo]:'),
    ).toBeVisible()
    await enter(page, 'U')
    await expect(page.getByLabel('Specify next point or [Undo]:')).toBeVisible()
    await enter(page, '@0,60')
    await enter(page, 'C')
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()

    const corners = [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
    ]
    const { entities } = await currentDrawing(page)

    expect(entities.map(({ geometry }) => geometry)).toEqual([
        {
            type: 'polyline',
            closed: true,
            segments: corners.map((start, index) => ({
                type: 'line',
                start,
                end: corners[(index + 1) % corners.length],
            })),
        },
    ])

    await undo.click()
    expect((await currentDrawing(page)).entities).toEqual([])
    await expect(undo).toBeDisabled()
})

test('the Pline button draws an open polyline with clicks', async ({
    page,
}) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Pline' }).click()

    const viewport = page.getByRole('main', { name: 'Drawing viewport' })

    await viewport.click({ position: { x: 100, y: 100 } })
    await viewport.click({ position: { x: 200, y: 100 } })
    await viewport.click({ position: { x: 200, y: 160 } })
    await page.keyboard.press('Escape')

    const { entities } = await currentDrawing(page)

    expect(entities.map(({ geometry }) => geometry)).toMatchObject([
        { type: 'polyline', closed: false, segments: [{}, {}] },
    ])
})
