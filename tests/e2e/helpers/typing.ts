import { expect, type Page } from '@playwright/test'

/** Types the text on the page and submits it with Enter. */
export async function enter(page: Page, text: string): Promise<void> {
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
}

/** Draws a line from (0,0) to (100,0) by typing on the page, waiting for each prompt. */
export async function typeLine(page: Page): Promise<void> {
    await enter(page, 'L')
    await expect(page.getByLabel('Specify first point:')).toBeVisible()
    await enter(page, '0,0')
    await expect(page.getByLabel('Specify next point:')).toBeVisible()
    await enter(page, '@100,0')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Command:', { exact: true })).toBeVisible()
}
