import { createRenderer, h, nextTick, shallowRef } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { type Command } from '../commands/command'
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
function mountToolbar(onStart = vi.fn()) {
    const active = shallowRef<Command>()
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
        h(CommandToolbar, { active: active.value, onStart }),
    )

    app.mount(root)

    const buttons = () => nodesUnder(root).filter(({ tag }) => tag === 'button')

    return { app, active, root, buttons }
}

describe('command toolbar', () => {
    it('shows a Line button with its icon, name and alias', () => {
        const { app, root, buttons } = mountToolbar()
        const [line] = buttons()
        const toolbar = nodesUnder(root).find(({ tag }) => tag === 'div')

        expect(toolbar?.props).toMatchObject({
            role: 'toolbar',
            'aria-label': 'Tools',
        })
        expect(buttons()).toHaveLength(1)
        expect(line?.props).toMatchObject({
            type: 'button',
            'aria-label': 'Line',
            title: 'Line (L)',
            'aria-pressed': false,
        })
        expect(nodesUnder(line!).map(({ tag }) => tag)).toEqual([
            'svg',
            'path',
            'circle',
            'circle',
        ])
        app.unmount()
    })

    it('starts the command on click and shows it pressed while it runs', async () => {
        const onStart = vi.fn()
        const { app, active, buttons } = mountToolbar(onStart)
        const click = buttons()[0]!.props.onClick as () => void

        click()
        expect(onStart).toHaveBeenCalledWith(lineCommand)

        active.value = lineCommand
        await nextTick()
        expect(buttons()[0]!.props['aria-pressed']).toBe(true)
        app.unmount()
    })
})
