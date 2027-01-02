import { createRenderer, h, nextTick, shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { type Command } from '@/commands/command'
import { eraseCommand } from '@/commands/erase-command'
import { lineCommand } from '@/commands/line-command'
import CommandToolbar from '../components/CommandToolbar.vue'

interface TestNode {
    readonly tag: string
    readonly props: Record<string, unknown>
    readonly children: TestNode[]
}

/** Every node under the root, depth first. */
function nodesUnder(root: TestNode): TestNode[] {
    return root.children.flatMap((child) => [child, ...nodesUnder(child)])
}

/** Mounts the toolbar on a plain node tree that records element props. */
function mountToolbar() {
    const active = shallowRef<Command>()
    const saveOptions = shallowRef({ diskSave: false, saving: false })
    const history = shallowRef({
        canUndo: false,
        canRedo: false,
        readOnly: false,
    })
    const events = {
        onNewDrawing: vi.fn(),
        onOpenFile: vi.fn(),
        onSave: vi.fn(),
        onSaveAs: vi.fn(),
        onStart: vi.fn(),
        onUndo: vi.fn(),
        onRedo: vi.fn(),
        onZoomExtents: vi.fn(),
    }
    const root: TestNode = { tag: 'root', props: {}, children: [] }
    const renderer = createRenderer<TestNode, TestNode>({
        createElement: (tag) => ({ tag, props: {}, children: [] }),
        createText: () => ({ tag: '#text', props: {}, children: [] }),
        createComment: () => ({ tag: '#comment', props: {}, children: [] }),
        insert: (child, parent) => parent.children.push(child),
        remove: () => {},
        setText: () => {},
        setElementText: () => {},
        // eslint-disable-next-line max-params, @typescript-eslint/max-params -- mirrors Vue's patchProp signature
        patchProp: (node, key, _previous, next) => {
            node.props[key] = next
        },
        parentNode: () => null,
        nextSibling: () => null,
    })
    const app = renderer.createApp(() =>
        h(CommandToolbar, {
            active: active.value,
            ...history.value,
            ...saveOptions.value,
            ...events,
        }),
    )

    app.mount(root)

    /** The toolbar's button with this accessible name. */
    const button = (name: string) =>
        nodesUnder(root).find(
            ({ tag, props }) =>
                tag === 'button' && props['aria-label'] === name,
        )!
    /** Clicks the toolbar's button with this accessible name. */
    const click = (name: string) => (button(name).props.onClick as () => void)()

    return { app, active, history, saveOptions, events, root, button, click }
}

/** The tags inside a node, depth first. */
function tagsUnder(node: TestNode): string[] {
    return nodesUnder(node).map(({ tag }) => tag)
}

describe('command toolbar', () => {
    it('groups file, history, drawing and view buttons with dividers and an icon per button', () => {
        const { app, root, button } = mountToolbar()
        const toolbar = nodesUnder(root).find(({ tag }) => tag === 'div')!

        expect(toolbar.props).toMatchObject({
            role: 'toolbar',
            'aria-label': 'Tools',
        })

        const order = toolbar.children
            .filter(({ tag }) => tag !== '#text')
            .map(({ tag, props }) => props['aria-label'] ?? tag)

        expect(order).toEqual([
            'New',
            'Open',
            'Save',
            'Save As',
            'span',
            'Undo',
            'Redo',
            'span',
            'Line',
            'Pline',
            'Rectangle',
            'Erase',
            'span',
            'Zoom extents',
        ])
        expect(button('New').props).toMatchObject({
            type: 'button',
            title: 'New drawing',
        })
        expect(button('Open').props).toMatchObject({
            type: 'button',
            title: 'Open DXF file',
        })
        expect(button('Save').props).toMatchObject({
            type: 'button',
            title: 'Save (Ctrl/Cmd+S, downloads a DXF copy)',
        })
        expect(button('Save As').props).toMatchObject({
            type: 'button',
            title: 'Save As (downloads a DXF copy)',
        })
        expect(button('Undo').props).toMatchObject({
            type: 'button',
            title: 'Undo (Ctrl/Cmd+Z)',
        })
        expect(button('Redo').props).toMatchObject({
            type: 'button',
            title: 'Redo (Ctrl/Cmd+Shift+Z)',
        })
        expect(button('Line').props).toMatchObject({
            type: 'button',
            title: 'Line (L)',
            'aria-pressed': false,
        })
        expect(button('Pline').props).toMatchObject({
            type: 'button',
            title: 'Pline (PL)',
            'aria-pressed': false,
        })
        expect(button('Rectangle').props).toMatchObject({
            type: 'button',
            title: 'Rectangle (REC)',
            'aria-pressed': false,
        })
        expect(button('Erase').props).toMatchObject({
            type: 'button',
            title: 'Erase (E)',
            'aria-pressed': false,
        })
        expect(tagsUnder(button('New'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Open'))).toEqual(['svg', 'path'])
        expect(tagsUnder(button('Save'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Save As'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Undo'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Redo'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Line'))).toEqual([
            'svg',
            'path',
            'circle',
            'circle',
        ])
        expect(tagsUnder(button('Pline'))).toEqual([
            'svg',
            'path',
            'circle',
            'circle',
        ])
        expect(tagsUnder(button('Rectangle'))).toEqual([
            'svg',
            'path',
            'circle',
            'circle',
        ])
        expect(tagsUnder(button('Erase'))).toEqual([
            'svg',
            'path',
            'path',
            'path',
        ])
        expect(button('Zoom extents').props).toMatchObject({
            type: 'button',
            title: 'Zoom extents (double-click the middle button)',
        })
        expect(tagsUnder(button('Zoom extents'))).toEqual([
            'svg',
            'path',
            'path',
        ])
        app.unmount()
    })

    it('starts the command on click and shows it pressed while it runs', async () => {
        const { app, active, events, button, click } = mountToolbar()

        click('Line')
        expect(events.onStart).toHaveBeenCalledWith(lineCommand)
        click('Erase')
        expect(events.onStart).toHaveBeenLastCalledWith(eraseCommand)

        active.value = lineCommand
        await nextTick()
        expect(button('Line').props['aria-pressed']).toBe(true)
        app.unmount()
    })

    it('disables Undo and Redo when there is nothing to take back or bring back', async () => {
        const { app, history, events, button, click } = mountToolbar()

        expect(button('Undo').props.disabled).toBe(true)
        expect(button('Redo').props.disabled).toBe(true)

        history.value = { canUndo: true, canRedo: false, readOnly: false }
        await nextTick()
        expect(button('Undo').props.disabled).toBe(false)
        expect(button('Redo').props.disabled).toBe(true)

        history.value = { canUndo: false, canRedo: true, readOnly: false }
        await nextTick()
        expect(button('Undo').props.disabled).toBe(true)
        expect(button('Redo').props.disabled).toBe(false)

        click('Undo')
        click('Redo')
        expect(events.onUndo).toHaveBeenCalledTimes(1)
        expect(events.onRedo).toHaveBeenCalledTimes(1)
        app.unmount()
    })

    it('asks for a new drawing on click', () => {
        const { app, events, click } = mountToolbar()

        click('New')
        expect(events.onNewDrawing).toHaveBeenCalledTimes(1)
        app.unmount()
    })

    it('disables only the drawing tools and both save buttons in a read-only drawing', async () => {
        const { app, history, button } = mountToolbar()
        const names = [
            'New',
            'Open',
            'Save',
            'Save As',
            'Line',
            'Pline',
            'Rectangle',
            'Erase',
            'Zoom extents',
        ]
        const disabled = () =>
            names.filter((name) => button(name).props.disabled === true)

        expect(disabled()).toEqual([])

        history.value = { canUndo: false, canRedo: false, readOnly: true }
        await nextTick()
        expect(disabled()).toEqual([
            'Save',
            'Save As',
            'Line',
            'Pline',
            'Rectangle',
            'Erase',
        ])
        app.unmount()
    })

    it('blocks New and further writes while saving and keeps editing available', async () => {
        const { app, button, saveOptions } = mountToolbar()

        saveOptions.value = { diskSave: true, saving: true }
        await nextTick()
        expect(button('New').props.disabled).toBe(true)
        expect(button('Open').props.disabled).not.toBe(true)
        expect(button('Save').props).toMatchObject({
            title: 'Save (Ctrl/Cmd+S)',
            disabled: true,
        })
        expect(button('Save As').props).toMatchObject({
            title: 'Save As',
            disabled: true,
        })
        expect(button('Line').props.disabled).toBe(false)

        saveOptions.value = { diskSave: true, saving: false }
        await nextTick()
        expect(button('New').props.disabled).toBe(false)
        expect(button('Save').props.disabled).toBe(false)
        expect(button('Save As').props.disabled).toBe(false)
        app.unmount()
    })

    it('asks for a file to open on click', () => {
        const { app, events, click } = mountToolbar()

        click('Open')
        expect(events.onOpenFile).toHaveBeenCalledTimes(1)
        expect(events.onNewDrawing).not.toHaveBeenCalled()
        app.unmount()
    })

    it('distinguishes Save from Save As', () => {
        const { app, events, click } = mountToolbar()

        click('Save')
        expect(events.onSave).toHaveBeenCalledTimes(1)
        expect(events.onSaveAs).not.toHaveBeenCalled()
        click('Save As')
        expect(events.onSaveAs).toHaveBeenCalledTimes(1)
        expect(events.onSave).toHaveBeenCalledTimes(1)
        expect(events.onOpenFile).not.toHaveBeenCalled()
        app.unmount()
    })

    it('asks for zoom extents on click', () => {
        const { app, events, click } = mountToolbar()

        click('Zoom extents')
        expect(events.onZoomExtents).toHaveBeenCalledTimes(1)
        app.unmount()
    })
})
