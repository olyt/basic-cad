import { expect, type Page } from '@playwright/test'

/** Answers the browser's next warning about leaving the page. */
export async function answerWarning(page: Page, action: 'dismiss' | 'accept') {
    const dialog = await page.waitForEvent('dialog')

    await dialog[action]()
    expect(dialog.type()).toBe('beforeunload')
}
