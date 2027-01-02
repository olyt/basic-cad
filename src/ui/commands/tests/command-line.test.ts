import { createRenderer, h, markRaw, nextTick, shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sendInput, startCommand } from '@/commands/command-session'
import { lineCommand } from '@/commands/line-command'
import { rectangleCommand } from '@/commands/rectangle-command'
import { createEditorSession } from '@/ui/editor/editor-session'
import CommandLine from '../components/CommandLine.vue'

type Listener = (event: object) => void

interface TestNode {
    readonly tag: string
    readonly props: Record<string, unknown>
    readonly children: TestNode[]
    readonly listeners: Map<string, Listener[]>
    text: string
    value: string
    addEventListener(type: string, listener: Listener): void
    getRootNode(): null
}

/** A plain node that records its props, text, value and event listeners; like a DOM node, Vue never wraps it in a proxy. */
function testNode(tag: string, text = ''): TestNode {
    const listeners = new Map<string, Listener[]>()

    return markRaw({
        tag,
        props: {},
        children: [],
        listeners,
        text,
        value: '',
        addEventListener: (type, listener) =>
            listeners.set(type, [...(listeners.get(type) ?? []), listener]),
        getRootNode: () => null,
    })
}

/** Every node under the root, depth first. */
function nodesUnder(root: TestNode): TestNode[] {
    return root.children.flatMap((child) => [child, ...nodesUnder(child)])
}

/** Mounts the command line on a plain node tree, passing each new session back in as the app does. */
function mountCommandLine() {
    const session = shallowRef(createEditorSession('line'))
    const keyListeners = new Set<Listener>()
    const root = testNode('root')

    vi.stubGlobal('Document', class {})
    vi.stubGlobal('ShadowRoot', class {})
    vi.stubGlobal('window', {
        addEventListener: (_type: string, listener: Listener) =>
            keyListeners.add(listener),
        removeEventListener: (_type: string, listener: Listener) =>
            keyListeners.delete(listener),
    })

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
        h(CommandLine, {
            session: session.value,
            onChange: (next: typeof session.value) => (session.value = next),
        }),
    )

    app.mount(root)

    /** The first node with this class. */
    const byClass = (name: string) =>
        nodesUnder(root).find(({ props }) => props.class === name)!
    const input = byClass('command-input')
    /** Types text into the command line as the browser does. */
    const type = (text: string) => {
        input.value = text

        for (const listener of input.listeners.get('input') ?? []) {
            listener({ target: input })
        }
    }
    /** Presses a key in the command line. */
    const press = (key: string) => {
        const event = {
            key,
            code: key,
            ctrlKey: false,
            metaKey: false,
            altKey: false,
            shiftKey: false,
            target: input,
            isComposing: false,
            preventDefault: () => {},
        }

        for (const listener of keyListeners) {
            listener(event)
        }
    }

    return { app, session, root, byClass, input, type, press }
}

afterEach(() => vi.unstubAllGlobals())

describe('command line', () => {
    it('shows the prompt as the label of an empty text input', () => {
        const { app, root, byClass, input } = mountCommandLine()
        const section = nodesUnder(root).find(({ tag }) => tag === 'section')!
        const label = byClass('prompt')

        expect(section.props['aria-label']).toBe('Command line')
        expect(label.tag).toBe('label')
        expect(byClass('prompt-text').text).toBe('Command:')
        expect(nodesUnder(label)).toContain(input)
        expect(input.tag).toBe('input')
        expect(input.props).toMatchObject({ type: 'text', autocomplete: 'off' })
        expect(input.value).toBe('')
        app.unmount()
    })

    it('starts the typed command on Enter, clears the input, and shows the next prompt', async () => {
        const { app, session, byClass, input, type, press } = mountCommandLine()

        type('L')
        press('Enter')
        await nextTick()

        expect(session.value.active?.command).toBe(lineCommand)
        expect(byClass('prompt-text').text).toBe('Specify first point:')
        expect(input.value).toBe('')
        app.unmount()
    })

    it('clears unsubmitted text when the same tool starts again', async () => {
        const { app, session, input, type } = mountCommandLine()

        session.value = startCommand(session.value, rectangleCommand)
        await nextTick()
        session.value = sendInput(session.value, {
            kind: 'point',
            point: { x: 0, y: 0 },
        })
        await nextTick()
        type('@100,60')
        await nextTick()
        expect(input.value).toBe('@100,60')

        session.value = startCommand(session.value, rectangleCommand)
        await nextTick()
        expect(input.value).toBe('')
        app.unmount()
    })

    it('shows the message for input the command refuses', async () => {
        const { app, byClass, type, press } = mountCommandLine()
        const message = byClass('message')

        expect(message.props.role).toBe('status')
        expect(message.text).toBe('')

        type('circle')
        press('Enter')
        await nextTick()
        expect(message.text).toBe('Unknown command "circle".')
        app.unmount()
    })
})
