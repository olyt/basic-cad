import { createRenderer, h, markRaw } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { type DrawingNotice } from '../open-drawing'
import NoticeBar from '../components/NoticeBar.vue'

interface TestNode {
    readonly tag: string
    text: string
    readonly props: Record<string, unknown>
    readonly children: TestNode[]
}

/** A plain node; like a DOM node, Vue never wraps it in a proxy. */
function testNode(tag: string, text = ''): TestNode {
    return markRaw({ tag, text, props: {}, children: [] })
}

/** Every node under the root, depth first. */
function nodesUnder(root: TestNode): TestNode[] {
    return root.children.flatMap((child) => [child, ...nodesUnder(child)])
}

/** The node's text and its children's, trimmed. */
function textOf({ text, children }: TestNode): string {
    return (text + children.map(textOf).join('')).trim()
}

describe('notice bar', () => {
    it('shows the message and a button that shows what the notice opens', () => {
        const notice: DrawingNotice = {
            message: 'Read-only preview.',
            button: 'Import as new drawing',
            opens: { report: { title: 'Import', summary: '', sections: [] } },
        }
        const onShow = vi.fn()
        const root = testNode('root')
        const renderer = createRenderer<TestNode, TestNode>({
            createElement: (tag) => testNode(tag),
            createText: (text) => testNode('#text', text),
            createComment: () => testNode('#comment'),
            insert: (child, parent) => parent.children.push(child),
            remove: () => {},
            setText: (node, text) => (node.text = text),
            setElementText: (node, text) => (node.text = text),
            // eslint-disable-next-line max-params, @typescript-eslint/max-params -- mirrors Vue's patchProp signature
            patchProp: (node, key, _previous, next) => {
                node.props[key] = next
            },
            parentNode: () => null,
            nextSibling: () => null,
        })
        const app = renderer.createApp(() => h(NoticeBar, { notice, onShow }))

        app.mount(root)

        const nodes = nodesUnder(root)
        const button = nodes.find(({ tag }) => tag === 'button')!
        const onClick = button.props.onClick as () => void

        expect(nodes.filter(({ tag }) => tag === 'span').map(textOf)).toEqual([
            'Read-only preview.',
        ])
        expect(button.props.type).toBe('button')
        expect(textOf(button)).toBe('Import as new drawing')

        onClick()
        expect(onShow).toHaveBeenCalledTimes(1)
        expect(onShow.mock.calls[0]![0]).toBe(notice.opens)
        app.unmount()
    })
})
