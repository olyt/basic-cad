import { expect, test } from '@playwright/test'
import { currentDrawing } from './helpers/drawing'
import { checkDxf, modelSpace } from './helpers/dxf-check'
import { openFile } from './helpers/open-file'
import { enter } from './helpers/typing'

const FIXTURE = 'fixtures/dxf/r2000/ezdxf/primitives-mm.dxf'
const LINE = {
    type: 'line',
    start: { x: -25.5, y: 40 },
    end: { x: 94.75, y: -20 },
}

// Without the picker, Save downloads the file, so the test can read it.
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        Reflect.deleteProperty(window, 'showSaveFilePicker')
    })
})

test('M1: an opened fixture gets an exact line, survives undo and redo, and saves as DXF that ezdxf accepts', async ({
    page,
}, testInfo) => {
    await page.goto('/')
    await openFile(page, FIXTURE)
    await page.getByRole('dialog').getByRole('button', { name: 'Open' }).click()

    const opened = (await currentDrawing(page)).entities

    await enter(page, 'L')
    await expect(page.getByLabel('Specify first point:')).toBeVisible()
    await enter(page, '-25.5,40')
    await expect(page.getByLabel('Specify next point:')).toBeVisible()
    await enter(page, '@120.25,-60')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()

    const drawn = (await currentDrawing(page)).entities

    expect(drawn.slice(0, -1)).toEqual(opened)
    expect(drawn.at(-1)?.geometry).toEqual(LINE)

    await page.keyboard.press('ControlOrMeta+Z')
    expect((await currentDrawing(page)).entities).toEqual(opened)
    await page.keyboard.press('ControlOrMeta+Shift+Z')
    expect((await currentDrawing(page)).entities).toEqual(drawn)

    const saved = page.waitForEvent('download')

    await page.keyboard.press('ControlOrMeta+S')

    const download = await saved
    const file = testInfo.outputPath(download.suggestedFilename())

    expect(download.suggestedFilename()).toBe('primitives-mm.dxf')
    await download.saveAs(file)

    const report = checkDxf(file)
    const entities = modelSpace(report)

    expect(report.version).toBe('AC1015')
    expect(entities).toHaveLength(opened.length + 1)
    expect(entities.at(-1)).toMatchObject({
        type: 'LINE',
        layer: report.current_layer,
        geometry: {
            start: [LINE.start.x, LINE.start.y, 0],
            end: [LINE.end.x, LINE.end.y, 0],
        },
    })
})
