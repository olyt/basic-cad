import { createRenderer, h, nextTick, shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { type Command } from '../commands/command'
import { eraseCommand } from '../commands/erase-command'
import { lineCommand } from '../commands/line-command'
import CommandToolbar from './CommandToolbar.vue'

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
    const history = shallowRef({
        canUndo: false,
        canRedo: false,
        readOnly: false,
    })
    const events = {
        onNewDrawing: vi.fn(),
        onOpenFile: vi.fn(),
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

    return { app, active, history, events, root, button, click }
}

/** The tags inside a node, depth first. */
function tagsUnder(node: TestNode): string[] {
    return nodesUnder(node).map(({ tag }) => tag)
}

describe('command toolbar', () => {
    it('shows New, Open and Save As, Undo and Redo, the Line and Erase buttons, and Zoom extents, split by dividers, each with an icon', () => {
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
            'Save As',
            'span',
            'Undo',
            'Redo',
            'span',
            'Line',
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
        expect(button('Erase').props).toMatchObject({
            type: 'button',
            title: 'Erase (E)',
            'aria-pressed': false,
        })
        expect(tagsUnder(button('New'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Open'))).toEqual(['svg', 'path'])
        expect(tagsUnder(button('Save As'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Undo'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Redo'))).toEqual(['svg', 'path', 'path'])
        expect(tagsUnder(button('Line'))).toEqual([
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

    it('disables only the drawing tools and Save As in a read-only drawing', async () => {
        const { app, history, button } = mountToolbar()
        const names = [
            'New',
            'Open',
            'Save As',
            'Line',
            'Erase',
            'Zoom extents',
        ]
        const disabled = () =>
            names.filter((name) => button(name).props.disabled === true)

        expect(disabled()).toEqual([])

        history.value = { canUndo: false, canRedo: false, readOnly: true }
        await nextTick()
        expect(disabled()).toEqual(['Save As', 'Line', 'Erase'])
        app.unmount()
    })

    it('asks for a file to open on click', () => {
        const { app, events, click } = mountToolbar()

        click('Open')
        expect(events.onOpenFile).toHaveBeenCalledTimes(1)
        expect(events.onNewDrawing).not.toHaveBeenCalled()
        app.unmount()
    })

    it('asks to save a copy on click', () => {
        const { app, events, click } = mountToolbar()

        click('Save As')
        expect(events.onSaveAs).toHaveBeenCalledTimes(1)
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
