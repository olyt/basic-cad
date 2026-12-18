import { expect, test, type Page } from '@playwright/test'
import { openFile } from './helpers/open-file'
import { typeLine } from './helpers/typing'
import { answerWarning } from './helpers/unload-warning'

interface FileCopy {
    name: string
    text: string
}

declare global {
    interface Window {
        closeDxf(file: FileCopy): Promise<void>
    }
}

/** Give each picker call a new destination and optionally hold close() in flight. */
async function start(page: Page, closed?: Promise<void>) {
    const writes: FileCopy[] = []

    await page.exposeFunction('closeDxf', (file: FileCopy) => {
        writes.push(file)

        return closed
    })
    await page.addInitScript(() => {
        let count = 0

        const pick = async () => {
            const name = `plan-${++count}.dxf`
            const createWritable = async () => {
                let text = ''
                const write = async (data: BlobPart) => {
                    text = await new Blob([data]).text()
                }

                return { write, close: () => window.closeDxf({ name, text }) }
            }

            return { name, createWritable }
        }

        Object.defineProperty(window, 'showSaveFilePicker', { value: pick })
    })
    await page.goto('/')

    return {
        writes,
        save: page.getByRole('button', { name: 'Save', exact: true }),
        saveAs: page.getByRole('button', { name: 'Save As', exact: true }),
    }
}

test('Save reuses the destination chosen by Ctrl/Cmd+S and then Save As', async ({
    page,
}) => {
    const { writes, save, saveAs } = await start(page)

    await typeLine(page)
    await page.keyboard.press('ControlOrMeta+S')
    await expect(page.getByText('Saved: plan-1.dxf')).toBeVisible()
    await expect(page).toHaveTitle('basic-cad')
    expect(writes[0]?.text).toContain('AC1015')
    expect(writes[0]?.text).toMatch(/^LINE$/m)

    await typeLine(page)
    await save.click()
    await expect(page).toHaveTitle('basic-cad')
    await saveAs.click()
    await expect(page.getByText('Saved: plan-2.dxf')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+Z')
    await save.click()
    await expect(page).toHaveTitle('basic-cad')

    expect(writes.map(({ name }) => name)).toEqual([
        'plan-1.dxf',
        'plan-1.dxf',
        'plan-2.dxf',
        'plan-2.dxf',
    ])
    expect(writes[1]?.text.match(/^LINE$/gm)).toHaveLength(2)
    expect(writes[3]?.text.match(/^LINE$/gm)).toHaveLength(1)
    await page.getByRole('button', { name: 'New' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByText('Saved: plan-2.dxf')).toBeHidden()
})

test('closing a file saves only the revision captured before a later edit', async ({
    page,
}) => {
    let finish!: () => void
    const closed = new Promise<void>((resolve) => (finish = resolve))
    const { writes, save, saveAs } = await start(page, closed)

    await typeLine(page)
    await save.click()
    await expect.poll(() => writes.length).toBe(1)
    await expect(save).toBeDisabled()
    await expect(saveAs).toBeDisabled()
    await expect(page).toHaveTitle('* basic-cad')
    await typeLine(page)
    await page.keyboard.press('ControlOrMeta+S')
    finish()
    await expect(save).toBeEnabled()
    expect(writes).toHaveLength(1)
    await expect(page).toHaveTitle('* basic-cad')
    await page.keyboard.press('ControlOrMeta+Z')
    await expect(page).toHaveTitle('basic-cad')
})

test('reloading warns during a write, even with no unsaved changes', async ({
    page,
}) => {
    let finish!: () => void
    const closed = new Promise<void>((resolve) => (finish = resolve))
    const { writes, save } = await start(page, closed)

    await save.click()
    await expect.poll(() => writes.length).toBe(1)
    await expect(page).toHaveTitle('basic-cad')
    await Promise.all([
        answerWarning(page, 'dismiss'),
        page.evaluate(() => location.reload()),
    ])

    finish()
    await expect(page.getByText('Saved: plan-1.dxf')).toBeVisible()

    const dialogs: string[] = []

    page.on('dialog', (dialog) => {
        dialogs.push(dialog.type())

        return dialog.accept()
    })
    await page.reload()
    expect(dialogs).toEqual([])
})

test('a late save moves focus to Cancel if Open would now discard changes', async ({
    page,
}) => {
    let finish!: () => void
    const closed = new Promise<void>((resolve) => (finish = resolve))
    const { writes, save } = await start(page, closed)
    const dialog = page.getByRole('dialog')

    await typeLine(page)
    await save.click()
    await expect.poll(() => writes.length).toBe(1)
    await page.keyboard.press('ControlOrMeta+Z')
    await expect(page).toHaveTitle('basic-cad')
    await openFile(page, 'fixtures/dxf/r2000/ezdxf/primitives-mm.dxf')
    await expect(dialog.getByRole('button', { name: 'Open' })).toBeFocused()

    finish()
    await expect(dialog).toContainText('unsaved changes')
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    await expect(page).toHaveTitle('* basic-cad')
})

test('a read-only preview blocks both buttons and consumes Ctrl+S', async ({
    page,
}) => {
    const { writes, save, saveAs } = await start(page)

    await openFile(page, 'fixtures/dxf/r2000/ezdxf/unsupported-content.dxf')
    await page.getByRole('button', { name: 'Open read-only' }).click()
    await expect(save).toBeDisabled()
    await expect(saveAs).toBeDisabled()

    const allowed = await page.evaluate(() =>
        window.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 's',
                code: 'KeyS',
                ctrlKey: true,
                cancelable: true,
            }),
        ),
    )

    expect(allowed).toBe(false)
    expect(writes).toEqual([])
})
