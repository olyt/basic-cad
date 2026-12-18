import { readFile } from 'node:fs/promises'
import { expect, test, type Download, type Page } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { openFile } from './helpers/open-file'
import { enter, typeLine } from './helpers/typing'

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        Reflect.deleteProperty(window, 'showSaveFilePicker')
    })
})

/** Presses Save As and waits for the download it starts. */
async function saveAs(page: Page): Promise<Download> {
    const download = page.waitForEvent('download')

    await page.getByRole('button', { name: 'Save As', exact: true }).click()

    return download
}

test('Ctrl/Cmd+S downloads a copy when the file picker is unavailable', async ({
    page,
}) => {
    await page.goto('/')
    await typeLine(page)

    const download = page.waitForEvent('download')

    await page.keyboard.press('ControlOrMeta+S')
    expect((await download).suggestedFilename()).toBe('untitled.dxf')
    await expect(page.getByText('Unsaved changes')).toBeVisible()
})

test('downloads a new drawing as untitled.dxf that opens again, never claiming it is saved', async ({
    page,
}) => {
    const started = page.getByText('Download started: untitled.dxf')

    await page.goto('/')
    await typeLine(page)

    const download = await saveAs(page)
    const buffer = await readFile(await download.path())
    const drawn = await currentDrawing(page)

    expect(download.suggestedFilename()).toBe('untitled.dxf')
    expect(buffer.toString('latin1')).toContain('AC1015')
    await expect(started).toBeVisible()
    await expect(page.getByText('Unsaved changes')).toBeVisible()
    await expect(page).toHaveTitle('* basic-cad')

    await page.keyboard.press('ControlOrMeta+Z')
    await expect(started).toBeHidden()
    await page.keyboard.press('ControlOrMeta+Shift+Z')
    await expect(started).toBeVisible()

    await openFile(page, {
        name: 'untitled.dxf',
        mimeType: 'application/dxf',
        buffer,
    })
    await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Discard and open' })
        .click()

    const reopened = await currentDrawing(page)

    expect(reopened.entities.map(({ geometry }) => geometry)).toEqual(
        drawn.entities.map(({ geometry }) => geometry),
    )
    await expect(started).toBeHidden()
})

test('Save As finishes LINE and keeps only accepted segments as one undo step', async ({
    page,
}) => {
    const started = page.getByText('Download started: untitled.dxf')

    await page.goto('/')
    await saveAs(page)
    await enter(page, 'L')
    await enter(page, '0,0')
    await expect(started).toBeVisible()
    await expect(page).toHaveTitle('basic-cad')

    await enter(page, '100,0')
    await expect(started).toBeHidden()
    await expect(page).toHaveTitle('* basic-cad')
    await enter(page, '100,50')
    await page.keyboard.type('200,50')

    const download = await saveAs(page)
    const buffer = await readFile(await download.path())

    await expect(page.getByLabel('Command:', { exact: true })).toHaveValue('')
    await expect(started).toBeVisible()
    await expect(page.getByText('Unsaved changes')).toBeVisible()
    expect((await currentDrawing(page)).entities).toHaveLength(2)

    await page.keyboard.press('ControlOrMeta+Z')
    expect((await currentDrawing(page)).entities).toEqual([])
    await expect(page).toHaveTitle('basic-cad')
    await expect(started).toBeHidden()

    await openFile(page, {
        name: 'lines.dxf',
        mimeType: 'application/dxf',
        buffer,
    })
    await page.getByRole('dialog').getByRole('button', { name: 'Open' }).click()

    const reopened = await currentDrawing(page)

    expect(reopened.entities.map(({ geometry }) => geometry)).toEqual([
        { type: 'line', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
        { type: 'line', start: { x: 100, y: 0 }, end: { x: 100, y: 50 } },
    ])
})

test('downloads an opened file under its own name', async ({ page }) => {
    await page.goto('/')
    await openFile(page, 'fixtures/dxf/r2000/ezdxf/primitives-mm.dxf')
    await page.getByRole('dialog').getByRole('button', { name: 'Open' }).click()

    const download = await saveAs(page)

    expect(download.suggestedFilename()).toBe('primitives-mm.dxf')
    await expect(
        page.getByText('Download started: primitives-mm.dxf'),
    ).toBeVisible()
    await expect(page.getByText('Unsaved changes')).toBeHidden()
})
