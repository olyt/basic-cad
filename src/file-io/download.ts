// Revoking the address at once can cancel the download in some browsers.
const REVOKE_DELAY_MS = 60_000

/** Hands DXF text to the browser as a download with this name; the browser decides where it goes. */
export function downloadDxf(fileName: string, text: string): void {
    const url = URL.createObjectURL(
        new Blob([text], { type: 'application/dxf' }),
    )

    try {
        const link = document.createElement('a')

        link.href = url
        link.download = fileName
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
    } catch (error) {
        URL.revokeObjectURL(url)
        throw error
    }
}
