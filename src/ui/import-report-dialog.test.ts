import { createRenderer, h, markRaw } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { type ImportReport } from './import-report'
import ImportReportDialog from './ImportReportDialog.vue'

interface TestNode {
    readonly tag: string
    text: string
    readonly props: Record<string, unknown>
    readonly children: TestNode[]
    readonly showModal: () => void
}

/** A plain node; like a DOM node, Vue never wraps it in a proxy. */
function testNode(tag: string, text = ''): TestNode {
    return markRaw({
        tag,
        text,
        props: {},
        children: [],
        showModal: vi.fn(),
    })
}

/** Every node under the root, depth first. */
function nodesUnder(root: TestNode): TestNode[] {
    return root.children.flatMap((child) => [child, ...nodesUnder(child)])
}

/** The node's text and its children's, trimmed. */
function textOf({ text, children }: TestNode): string {
    return (text + children.map(textOf).join('')).trim()
}

const CLEAN: ImportReport = {
    title: 'Open plan.dxf',
    summary: '2 lines, 1 layer. Units: inches.',
    canOpen: true,
    readOnly: false,
    sections: [],
}

/** Mounts the dialog on a plain node tree. */
function mountDialog(report: ImportReport) {
    const events = { onOpen: vi.fn(), onCancel: vi.fn() }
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
    const app = renderer.createApp(() =>
        h(ImportReportDialog, { report, ...events }),
    )

    app.mount(root)

    /** The nodes with this tag. */
    const all = (tag: string) =>
        nodesUnder(root).filter((node) => node.tag === tag)
    /** Clicks the button with this text. */
    const click = (text: string) => {
        const button = all('button').find((node) => textOf(node) === text)!
        const onClick = button.props.onClick as () => void

        onClick()
    }

    return { app, events, all, click, dialog: all('dialog')[0]! }
}

describe('import report dialog', () => {
    it('shows as a modal that offers to open the file, with Open focused', () => {
        const { app, events, all, click, dialog } = mountDialog(CLEAN)
        const focused = all('button').filter(({ props }) => {
            const { autofocus } = props

            return autofocus === '' || autofocus === true
        })

        expect(dialog.showModal).toHaveBeenCalledTimes(1)
        expect(all('h2').map(textOf)).toEqual([CLEAN.title])
        expect(dialog.props['aria-labelledby']).toBe(all('h2')[0]!.props.id)
        expect(all('p').map(textOf)).toEqual([CLEAN.summary])
        expect(all('button').map(textOf)).toEqual(['Cancel', 'Open'])
        expect(focused.map(textOf)).toEqual(['Open'])

        click('Open')
        expect(events.onOpen).toHaveBeenCalledTimes(1)
        expect(events.onCancel).not.toHaveBeenCalled()
        app.unmount()
    })

    it('names the Open button for a read-only drawing', () => {
        const { app, all, click, events } = mountDialog({
            ...CLEAN,
            readOnly: true,
        })

        expect(all('button').map(textOf)).toEqual(['Cancel', 'Open read-only'])
        click('Open read-only')
        expect(events.onOpen).toHaveBeenCalledTimes(1)
        app.unmount()
    })

    it('cancels from its button and when the browser closes it', () => {
        const { app, events, click, dialog } = mountDialog(CLEAN)

        click('Cancel')
        expect(events.onCancel).toHaveBeenCalledTimes(1)

        const onClose = dialog.props.onClose as () => void

        onClose()
        expect(events.onCancel).toHaveBeenCalledTimes(2)
        expect(events.onOpen).not.toHaveBeenCalled()
        app.unmount()
    })

    it('lists the notes with the details folded, and only closes when the file can’t open', () => {
        const { app, all } = mountDialog({
            ...CLEAN,
            canOpen: false,
            sections: [
                {
                    kind: 'unsupported',
                    title: 'Problems',
                    lines: ['Unsupported TEXT.', 'Unsupported HATCH.'],
                },
                { kind: 'metadata', title: 'Other details', lines: ['Ok.'] },
            ],
        })

        expect(all('summary').map(textOf)).toEqual([
            'Problems (2)',
            'Other details (1)',
        ])
        expect(all('details').map(({ props }) => props.open)).toEqual([
            true,
            false,
        ])
        expect(all('li').map(textOf)).toEqual([
            'Unsupported TEXT.',
            'Unsupported HATCH.',
            'Ok.',
        ])
        expect(all('button').map(textOf)).toEqual(['Close'])
        app.unmount()
    })
})
