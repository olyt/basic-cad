import { expect, test, type Page } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { openFile } from './helpers/open-file'
import { typeLine } from './helpers/typing'

const FIXTURES = 'fixtures/dxf/r2000/ezdxf'
// Its box spans (1, 2) to (34, 8).
const EDITABLE = `${FIXTURES}/primitives-mm.dxf`
// Its one supported line runs from (0, 0) to (10, 0).
const UNSUPPORTED = `${FIXTURES}/unsupported-content.dxf`

/** Holds the first file's bytes until the test lets the import finish. */
async function openSlowFile(page: Page) {
    const held = await page.evaluateHandle(() => {
        const read = File.prototype.arrayBuffer
        const ready = new Promise<() => void>((notify) => {
            File.prototype.arrayBuffer = async function () {
                File.prototype.arrayBuffer = read

                const bytes = await read.call(this)

                await new Promise<void>((resume) => notify(resume))

                return bytes
            }
        })

        return { ready }
    })

    await openFile(page, UNSUPPORTED)

    return () =>
        held.evaluate(async ({ ready }) => {
            const resume = await ready

            resume()
            // Let the import and Vue's pending DOM updates finish before checking.
            await new Promise(requestAnimationFrame)
        })
}

test('a late read cannot replace the next file’s report', async ({ page }) => {
    const dialog = page.getByRole('dialog', { name: 'Open primitives-mm.dxf' })

    await page.goto('/')

    const finish = await openSlowFile(page)

    await openFile(page, EDITABLE)
    await expect(dialog).toBeVisible()
    await finish()
    await expect(dialog).toBeVisible()
})

test('New discards an unfinished Open', async ({ page }) => {
    await page.goto('/')

    const finish = await openSlowFile(page)

    await page.getByRole('button', { name: 'New', exact: true }).click()
    await finish()
    await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('keeps command text on Cancel and clears it on Open', async ({ page }) => {
    const dialog = page.getByRole('dialog')
    const input = page.getByLabel('Command:', { exact: true })

    await page.goto('/')
    await input.fill('L')
    await openFile(page, EDITABLE)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(input).toHaveValue('L')

    await openFile(page, EDITABLE)
    await dialog.getByRole('button', { name: 'Open' }).click()
    await expect(input).toHaveValue('')
})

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

    await expect(dialog).toContainText('unsaved changes')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await dialog
        .getByRole('button', { name: 'Discard and open', exact: true })
        .click()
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
    await expect(dialog).toContainText('Open unsupported-content.dxf')
    await expect(
        dialog.getByRole('button', { name: 'Discard and open read-only' }),
    ).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()

    await openFile(page, {
        name: 'broken.dxf',
        mimeType: '',
        buffer: Buffer.from('not a DXF'),
    })
    await expect(dialog).toContainText("Can't open broken.dxf")
    await expect(dialog).not.toContainText('unsaved changes')
    await expect(
        dialog.getByRole('button', { name: 'Open', exact: true }),
    ).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()

    expect(await currentDrawing(page)).toEqual(before)
    await expect(page).toHaveTitle('* basic-cad')
})

test('opens an unsupported file read-only until a new drawing', async ({
    page,
}) => {
    const dialog = page.getByRole('dialog')
    const banner = page.getByText('Read-only preview.')
    const message = page.getByRole('region', { name: 'Command line' })
    const line = page.getByRole('button', { name: 'Line', exact: true })

    await page.goto('/')
    await openFile(page, UNSUPPORTED)
    await expect(dialog).toContainText(
        "Some of its content isn't supported yet, so it opens read-only. 1 line, 2 layers. Units: millimeters.",
    )
    await expect(dialog).toContainText('Unsupported entity type "TEXT".')
    await dialog.getByRole('button', { name: 'Open read-only' }).click()
    await expect(dialog).toBeHidden()

    await expect(banner).toBeVisible()
    await expect(line).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Erase' })).toBeDisabled()
    await expect(page).toHaveTitle('basic-cad')

    await page.keyboard.type('L')
    await page.keyboard.press('Enter')
    await expect(message).toContainText('This drawing is read-only.')
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(message).not.toContainText('This drawing is read-only.')
    await page.getByLabel('Drawing viewport').click()
    await page.keyboard.press('Delete')
    await expect(message).toContainText('This drawing is read-only.')

    const { entities } = await currentDrawing(page)

    expect(entities.map(({ geometry }) => geometry)).toEqual([
        { type: 'line', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    ])

    await page.getByRole('button', { name: 'New', exact: true }).click()
    await expect(banner).toBeHidden()
    await expect(line).toBeEnabled()
})

test('imports what a preview shows as a new drawing that keeps its report', async ({
    page,
}) => {
    const dialog = page.getByRole('dialog')
    const notice = page.getByRole('banner')

    await page.goto('/')
    await openFile(page, UNSUPPORTED)
    await dialog.getByRole('button', { name: 'Open read-only' }).click()

    const preview = await currentDrawing(page)

    await notice.getByRole('button', { name: 'Import as new drawing' }).click()
    await expect(dialog).toContainText(
        'Import unsupported-content.dxf as a new drawing',
    )
    await expect(dialog).toContainText(
        'It gets what the preview shows: 1 line, 2 layers. Units: millimeters. Whatever the problems below refer to is left out.',
    )
    await expect(dialog).toContainText('Unsupported entity type "TEXT".')
    await dialog.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(dialog).toBeHidden()

    await expect(notice).toContainText(
        'Untitled drawing imported from unsupported-content.dxf.',
    )
    await expect(
        page.getByRole('button', { name: 'Line', exact: true }),
    ).toBeEnabled()

    const imported = await currentDrawing(page)

    expect(imported.id).not.toBe(preview.id)
    expect(imported.entities).toEqual(preview.entities)

    await typeLine(page)
    expect((await currentDrawing(page)).entities).toHaveLength(2)
    await expect(page).toHaveTitle('* basic-cad')

    await notice.getByRole('button', { name: 'Import report' }).click()
    await expect(dialog).toContainText('Unsupported entity type "TEXT".')
    await expect(dialog.getByRole('button')).toHaveText(['Close'])
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await page.getByRole('button', { name: 'New', exact: true }).click()
    await dialog
        .getByRole('button', { name: 'Discard and start a new drawing' })
        .click()
    await expect(notice.getByRole('button')).toHaveCount(0)
})
