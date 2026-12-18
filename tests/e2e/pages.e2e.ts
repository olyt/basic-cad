import { expect, test } from '@playwright/test'
import { typeLine } from './helpers/typing'

/** A script or stylesheet the page loaded. */
interface LoadedFile {
    readonly url: string
    readonly type: string
    readonly ok: boolean
}

const FILE_TYPES = new Set(['script', 'stylesheet'])

test('the Pages build loads from its path, draws a line and undoes it', async ({
    page,
}) => {
    const files: LoadedFile[] = []

    page.on('response', (response) => {
        const type = response.request().resourceType()

        if (FILE_TYPES.has(type)) {
            files.push({ url: response.url(), type, ok: response.ok() })
        }
    })
    await page.goto('./')
    await typeLine(page)

    const undo = page.getByRole('button', { name: 'Undo' })

    await expect(undo).toBeEnabled()
    await page.keyboard.press('ControlOrMeta+Z')
    await expect(undo).toBeDisabled()

    const home = page.url()
    const strays = files.filter(({ url, ok }) => !ok || !url.startsWith(home))

    expect(files.map(({ type }) => type)).toEqual(
        expect.arrayContaining([...FILE_TYPES]),
    )
    expect(strays).toEqual([])
})
