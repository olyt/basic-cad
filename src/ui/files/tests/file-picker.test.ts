import { createRenderer, h, markRaw, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import FilePicker from '../components/FilePicker.vue'

/** Mounts the file picker on a fake input. */
function mountPicker() {
    const onPick = vi.fn()
    const picker = ref<InstanceType<typeof FilePicker>>()
    const props: Record<string, unknown> = {}
    const input = markRaw({ props, click: vi.fn(), value: '' })
    const renderer = createRenderer<object, object>({
        createElement: () => input,
        createText: () => ({}),
        createComment: () => ({}),
        insert: () => {},
        remove: () => {},
        setText: () => {},
        setElementText: () => {},
        // eslint-disable-next-line max-params, @typescript-eslint/max-params -- mirrors Vue's patchProp signature
        patchProp: (_node, key, _previous, next) => {
            props[key] = next
        },
        parentNode: () => null,
        nextSibling: () => null,
    })
    const app = renderer.createApp(() => h(FilePicker, { ref: picker, onPick }))

    app.mount({})

    /** Ends the browser's picker with these files. */
    const change = (files: readonly File[]) => {
        const target = { files, value: files[0]?.name ?? '' }
        const onChange = props.onChange as (event: object) => void

        onChange({ target })

        return target
    }

    return { app, input, picker, onPick, change }
}

describe('file picker', () => {
    it('opens the browser picker for DXF files', () => {
        const { app, input, picker } = mountPicker()

        expect(input.props).toMatchObject({ type: 'file', accept: '.dxf' })
        picker.value!.choose()
        expect(input.click).toHaveBeenCalledTimes(1)
        app.unmount()
    })

    it('hands over the picked file and lets it be picked again', () => {
        const { app, onPick, change } = mountPicker()
        const file = new File([], 'plan.dxf')

        expect(change([file]).value).toBe('')
        expect(onPick).toHaveBeenCalledWith(file)
        change([])
        expect(onPick).toHaveBeenCalledTimes(1)
        app.unmount()
    })
})
