import { type FileChooser, type Page } from '@playwright/test'

/** Presses Open and picks a file. */
export async function openFile(
    page: Page,
    files: Parameters<FileChooser['setFiles']>[0],
): Promise<void> {
    const chooser = page.waitForEvent('filechooser')

    await page.getByRole('button', { name: 'Open' }).click()
    await (await chooser).setFiles(files)
}
