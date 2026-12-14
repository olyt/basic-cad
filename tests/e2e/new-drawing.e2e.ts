import { expect, test } from '@playwright/test'
import { currentDrawing } from './drawing'
import { typeLine } from './typing'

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
    await expect(page).toHaveTitle('basic-cad')
    await expect(unsaved).toBeHidden()
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

    const fresh = await currentDrawing(page)

    expect(fresh.id).not.toBe(first.id)
    expect(fresh).toMatchObject({ units: 'millimeters', entities: [] })
})
