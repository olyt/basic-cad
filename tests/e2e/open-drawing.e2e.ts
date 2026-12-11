import { expect, test, type FileChooser, type Page } from '@playwright/test'
import { currentDrawing } from './drawing'
import { typeLine } from './typing'

const FIXTURES = 'fixtures/dxf/r2000/ezdxf'
// Its box spans (1, 2) to (34, 8).
const EDITABLE = `${FIXTURES}/primitives-mm.dxf`
const UNSUPPORTED = `${FIXTURES}/unsupported-content.dxf`

/** Presses Open and picks a file. */
async function openFile(
    page: Page,
    files: Parameters<FileChooser['setFiles']>[0],
): Promise<void> {
    const chooser = page.waitForEvent('filechooser')

    await page.getByRole('button', { name: 'Open' }).click()
    await (await chooser).setFiles(files)
}

test('opens a DXF file after showing its report, fitted in the view', async ({
    page,
}) => {
    const dialog = page.getByRole('dialog', { name: 'Open primitives-mm.dxf' })

    await page.goto('/')
    await typeLine(page)
    await openFile(page, EDITABLE)
    await expect(dialog).toContainText(
        '1 line, 1 arc, 1 circle, 3 layers. Units: millimeters.',
    )

    const before = await currentDrawing(page)

    await page.keyboard.press('ControlOrMeta+Z')
    expect(await currentDrawing(page)).toEqual(before)

    await dialog.getByRole('button', { name: 'Open' }).click()
    await expect(dialog).toBeHidden()

    const { entities, units } = await currentDrawing(page)

    expect(entities.map(({ geometry }) => geometry.type)).toEqual([
        'line',
        'circle',
        'arc',
    ])
    expect(units).toBe('millimeters')
    await expect(page).toHaveTitle('basic-cad')
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()

    await page.getByLabel('Drawing viewport').hover()

    const center = await page.getByLabel('Cursor coordinates').textContent()
    const [x, y] = center!.split(',').map(Number)

    expect(x).toBeCloseTo(17.5, 1)
    expect(y).toBeCloseTo(5, 1)
})

test('leaves the drawing alone when the file is cancelled or can’t open', async ({
    page,
}) => {
    const dialog = page.getByRole('dialog')

    await page.goto('/')
    await typeLine(page)

    const before = await currentDrawing(page)

    await openFile(page, EDITABLE)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()

    await openFile(page, EDITABLE)
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await openFile(page, UNSUPPORTED)
    await expect(dialog).toContainText("Can't open unsupported-content.dxf")
    await expect(dialog).toContainText('Unsupported entity type "TEXT".')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()

    await openFile(page, {
        name: 'broken.dxf',
        mimeType: '',
        buffer: Buffer.from('not a DXF'),
    })
    await expect(dialog).toContainText("Can't open broken.dxf")
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()

    expect(await currentDrawing(page)).toEqual(before)
    await expect(page).toHaveTitle('* basic-cad')
})
