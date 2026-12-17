import { expect, test, type Page } from '@playwright/test'
import { currentDrawing } from './drawing'
import { enter, typeLine } from './typing'

async function answerWarning(page: Page, action: 'dismiss' | 'accept') {
    const dialog = await page.waitForEvent('dialog')

    await dialog[action]()
    expect(dialog.type()).toBe('beforeunload')
}

test('cancelling reload keeps the drawing and undoing the edit removes the warning', async ({
    page,
}) => {
    await page.goto('/')
    await typeLine(page)

    const drawn = await currentDrawing(page)

    await Promise.all([
        answerWarning(page, 'dismiss'),
        page.evaluate(() => location.reload()),
    ])
    expect(await currentDrawing(page)).toEqual(drawn)
    await expect(page).toHaveTitle('* basic-cad')

    await page.keyboard.press('ControlOrMeta+Z')
    await expect(page).toHaveTitle('basic-cad')

    const dialogs: string[] = []

    page.on('dialog', (dialog) => {
        dialogs.push(dialog.type())

        return dialog.accept()
    })
    await page.reload()
    expect(dialogs).toEqual([])
})

test('closing a tab warns about an accepted segment during LINE', async ({
    page,
}) => {
    await page.goto('/')
    await enter(page, 'L')
    await enter(page, '0,0')
    await enter(page, '100,0')

    await Promise.all([
        answerWarning(page, 'accept'),
        page.waitForEvent('close'),
        page.close({ runBeforeUnload: true }),
    ])
})
