import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { enter, typeLine } from './helpers/typing'

test('New clears unsubmitted command text', async ({ page }) => {
    const input = page.getByLabel('Command:', { exact: true })

    await page.goto('/')
    await input.fill('L')
    await page.getByRole('button', { name: 'New' }).click()
    await expect(input).toHaveValue('')
})

test('shows unsaved changes, and New starts an empty millimeter drawing', async ({
    page,
}) => {
    const unsaved = page.getByText('Unsaved changes')

    await page.goto('/')
    await expect(page).toHaveTitle('basic-cad')
    await expect(unsaved).toBeHidden()

    const first = await currentDrawing(page)

    await typeLine(page)
    await expect(page).toHaveTitle('* basic-cad')
    await expect(unsaved).toBeVisible()

    await page.keyboard.press('ControlOrMeta+Z')
    await expect(page).toHaveTitle('basic-cad')
    await expect(unsaved).toBeHidden()

    await page.keyboard.press('ControlOrMeta+Shift+Z')
    await expect(unsaved).toBeVisible()

    await page.getByRole('button', { name: 'New' }).click()

    const dialog = page.getByRole('dialog')

    await expect(dialog).toContainText('unsaved changes')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    expect((await currentDrawing(page)).entities).toHaveLength(1)
    await expect(unsaved).toBeVisible()

    await page.getByRole('button', { name: 'New' }).click()
    await dialog
        .getByRole('button', { name: 'Discard and start a new drawing' })
        .click()
    await expect(page).toHaveTitle('basic-cad')
    await expect(unsaved).toBeHidden()
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

    const fresh = await currentDrawing(page)

    expect(fresh.id).not.toBe(first.id)
    expect(fresh).toMatchObject({ units: 'millimeters', entities: [] })
})

test('cancelling New keeps LINE running with its accepted points and typed input', async ({
    page,
}) => {
    await page.goto('/')
    await enter(page, 'L')
    await enter(page, '0,0')
    await enter(page, '10,0')
    await page.keyboard.type('10,5')
    await page.getByRole('button', { name: 'New' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    // Keys stay paused until the closed dialog is removed, just after it hides.
    await expect(page.locator('dialog')).toHaveCount(0)
    await expect(page.getByLabel('Specify next point:')).toHaveValue('10,5')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    expect((await currentDrawing(page)).entities).toHaveLength(2)
    await page.keyboard.press('ControlOrMeta+Z')
    await page.getByRole('button', { name: 'New' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
})
