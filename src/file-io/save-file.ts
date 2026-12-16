const DXF_OPTIONS = {
    excludeAcceptAllOption: true,
    types: [
        { description: 'DXF drawing', accept: { 'application/dxf': ['.dxf'] } },
    ],
}

// The DOM library includes file handles but omits the optional picker.
type SavePicker = (
    options: typeof DXF_OPTIONS & { suggestedName: string },
) => Promise<FileSystemFileHandle>

export type DxfPicker = (
    name: string,
) => Promise<FileSystemFileHandle | undefined>

export function getDxfPicker(): DxfPicker | undefined {
    const host = globalThis as typeof globalThis & {
        showSaveFilePicker?: SavePicker
    }
    const pick = host.showSaveFilePicker

    if (typeof pick !== 'function') {
        return undefined
    }

    return async (suggestedName) => {
        try {
            return await pick.call(host, { ...DXF_OPTIONS, suggestedName })
        } catch (error) {
            // Only a picker abort means Cancel. An aborted write is a failure.
            if (error instanceof DOMException && error.name === 'AbortError') {
                return undefined
            }

            throw error
        }
    }
}

export async function writeDxfFile(
    file: FileSystemFileHandle,
    text: string,
): Promise<void> {
    if (!file.name.toLowerCase().endsWith('.dxf')) {
        throw new Error('Choose a file with the .dxf extension.')
    }

    const stream = await file.createWritable()

    try {
        await stream.write(text)
        await stream.close()
    } catch (error) {
        // A failed stream may already be closed. Preserve the original error.
        try {
            await stream.abort()
        } catch {
            // Nothing more to discard.
        }

        throw error
    }
}
