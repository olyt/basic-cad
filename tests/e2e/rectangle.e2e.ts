import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { enter } from './helpers/typing'

test('RECTANGLE draws one exact closed polyline from two typed corners', async ({
    page,
}) => {
    await page.goto('/')

    const undo = page.getByRole('button', { name: 'Undo' })

    await enter(page, 'REC')
    await expect(page.getByLabel('Specify first corner:')).toBeVisible()
    await enter(page, '0,0')
    await expect(page.getByLabel('Specify opposite corner:')).toBeVisible()
    await enter(page, '@100,60')
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()

    const corners = [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 60 },
        { x: 0, y: 60 },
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

test('the Rectangle button draws from two clicks, also with ortho on', async ({
    page,
}) => {
    await page.goto('/')
    await page.keyboard.press('F8')
    await expect(page.getByRole('button', { name: 'Ortho' })).toHaveAttribute(
        'aria-pressed',
        'true',
    )
    await page.getByRole('button', { name: 'Rectangle' }).click()

    const viewport = page.getByRole('main', { name: 'Drawing viewport' })

    await viewport.click({ position: { x: 100, y: 100 } })
    await viewport.click({ position: { x: 220, y: 160 } })
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()

    const { entities } = await currentDrawing(page)

    expect(entities.map(({ geometry }) => geometry)).toMatchObject([
        { type: 'polyline', closed: true, segments: [{}, {}, {}, {}] },
    ])
})
