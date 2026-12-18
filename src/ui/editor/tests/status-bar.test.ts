import { createRenderer, h, nextTick, shallowRef } from 'vue'
import { describe, expect, it } from 'vitest'
import { type Vector2 } from '@/geometry/math/vector'
import StatusBar from '../components/StatusBar.vue'

interface TestNode {
    readonly tag: string
    text: string
    parent?: TestNode
    readonly props: Record<string, unknown>
    readonly children: TestNode[]
}

/** A node with no props or children yet. */
function node(tag: string, text = ''): TestNode {
    return { tag, text, props: {}, children: [] }
}

/** The node's text and its children's, trimmed. */
function textOf({ text, children }: TestNode): string {
    return (text + children.map(textOf).join('')).trim()
}

/** Mounts the status bar on a plain node tree that records text and props. */
function mountStatusBar() {
    const state = shallowRef<{
        cursor?: Vector2
        fileStatus?: string
        unsaved: boolean
    }>({
        unsaved: false,
    })
    const root = node('root')
    const renderer = createRenderer<TestNode, TestNode>({
        createElement: (tag) => node(tag),
        createText: (text) => node('#text', text),
        createComment: () => node('#comment'),
        // eslint-disable-next-line max-params -- mirrors Vue's insert signature
        insert: (child, parent, anchor) => {
            const at = anchor ? parent.children.indexOf(anchor) : -1

            parent.children.splice(
                at < 0 ? parent.children.length : at,
                0,
                child,
            )
            child.parent = parent
        },
        remove: (child) => {
            const siblings = child.parent?.children ?? []

            siblings.splice(siblings.indexOf(child), 1)
        },
        setText: (target, text) => {
            target.text = text
        },
        setElementText: (target, text) => {
            target.text = text
        },
        // eslint-disable-next-line max-params, @typescript-eslint/max-params -- mirrors Vue's patchProp signature
        patchProp: (target, key, _previous, next) => {
            target.props[key] = next
        },
        parentNode: (child) => child.parent ?? null,
        nextSibling: (child) => {
            const siblings = child.parent?.children ?? []

            return siblings[siblings.indexOf(child) + 1] ?? null
        },
    })
    const app = renderer.createApp(() => h(StatusBar, state.value))

    app.mount(root)

    /** The status bar's items, skipping comments left by v-if. */
    const items = () =>
        root.children[0]!.children.filter(({ tag }) => tag !== '#comment')

    return { app, state, items }
}

describe('status bar', () => {
    it('shows "Unsaved changes" only while there are any, after the cursor coordinates', async () => {
        const { app, state, items } = mountStatusBar()

        expect(items()).toEqual([])

        state.value = { cursor: { x: 1, y: 2 }, unsaved: true }
        await nextTick()
        expect(items().map(textOf)).toEqual([
            '1.0000, 2.0000',
            'Unsaved changes',
        ])

        state.value = { cursor: { x: 1, y: 2 }, unsaved: false }
        await nextTick()
        expect(items().map(textOf)).toEqual(['1.0000, 2.0000'])
        app.unmount()
    })

    it('shows that a download started, before "Unsaved changes"', async () => {
        const { app, state, items } = mountStatusBar()

        state.value = {
            fileStatus: 'Download started: plan.dxf',
            unsaved: true,
        }
        await nextTick()
        expect(items().map(textOf)).toEqual([
            'Download started: plan.dxf',
            'Unsaved changes',
        ])

        state.value = { unsaved: true }
        await nextTick()
        expect(items().map(textOf)).toEqual(['Unsaved changes'])
        app.unmount()
    })
})
