import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadDxf } from '../download'

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('DXF download', () => {
    it('clicks a link to the text under the file name, and frees the address later', async () => {
        const link = { href: '', download: '', click: vi.fn() }
        const blobs: Blob[] = []
        const revoke = vi
            .spyOn(URL, 'revokeObjectURL')
            .mockImplementation(() => {})

        vi.useFakeTimers()
        vi.stubGlobal('document', { createElement: vi.fn(() => link) })
        vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
            blobs.push(blob as Blob)

            return 'blob:drawing'
        })

        downloadDxf('plan.dxf', '  0\nEOF\n')

        expect(link).toMatchObject({
            href: 'blob:drawing',
            download: 'plan.dxf',
        })
        expect(link.click).toHaveBeenCalledTimes(1)
        expect(blobs[0]!.type).toBe('application/dxf')
        expect(await blobs[0]!.text()).toBe('  0\nEOF\n')

        vi.advanceTimersByTime(59_999)
        expect(revoke).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(revoke).toHaveBeenCalledWith('blob:drawing')
    })

    it('frees the address immediately and propagates a failed click', () => {
        const error = new Error('Click failed')
        const link = {
            click: () => {
                throw error
            },
        }
        const revoke = vi
            .spyOn(URL, 'revokeObjectURL')
            .mockImplementation(() => {})

        vi.useFakeTimers()
        vi.stubGlobal('document', { createElement: () => link })
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:drawing')

        expect(() => downloadDxf('plan.dxf', '  0\nEOF\n')).toThrow(error)
        expect(revoke).toHaveBeenCalledWith('blob:drawing')
        vi.runAllTimers()
        expect(revoke).toHaveBeenCalledTimes(1)
    })
})
