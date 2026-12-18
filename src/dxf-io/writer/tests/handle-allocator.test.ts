import { describe, expect, it } from 'vitest'
import {
    allocateHandle,
    createHandleState,
    handleSeed,
    type HandleState,
} from '../handle-allocator'
import { handleKey } from '../../raw/inventory'

/** Allocates `count` handles from a fresh state. */
function allocateMany(count: number) {
    const handles: string[] = []
    let state = createHandleState()

    for (let index = 0; index < count; index += 1) {
        const allocated = allocateHandle(state)

        handles.push(allocated.handle)
        state = allocated.nextState
    }

    return { handles, state }
}

describe('DXF handle allocator', () => {
    it('allocates unique uppercase hexadecimal handles from 1', () => {
        const { handles, state } = allocateMany(300)

        expect(handleSeed(createHandleState())).toBe('1')
        expect(handles.slice(0, 3)).toEqual(['1', '2', '3'])
        expect(handles[9]).toBe('A')
        expect(handles[255]).toBe('100')
        expect(new Set(handles).size).toBe(300)
        expect(handles.every((handle) => handleKey(handle) === handle)).toBe(
            true,
        )
        expect(handleSeed(state)).toBe('12D')
    })

    it('keeps $HANDSEED above every allocated handle', () => {
        const { handles, state } = allocateMany(4_096)
        const seed = Number.parseInt(handleSeed(state), 16)

        expect(
            handles.every((handle) => Number.parseInt(handle, 16) < seed),
        ).toBe(true)
    })

    it('leaves the given state unchanged', () => {
        const state = createHandleState()

        expect(allocateHandle(state).handle).toBe('1')
        expect(allocateHandle(state).handle).toBe('1')
        expect(state).toEqual({ next: 1 })
    })

    it('stops before $HANDSEED would leave the safe integer range', () => {
        const last = { next: Number.MAX_SAFE_INTEGER - 1 }
        const allocated = allocateHandle(last)

        expect(allocated.handle).toBe('1FFFFFFFFFFFFE')
        expect(handleSeed(allocated.nextState)).toBe('1FFFFFFFFFFFFF')
        expect(() => allocateHandle(allocated.nextState)).toThrow(
            'DXF handles are exhausted.',
        )
    })

    it.each([0, -1, 1.5, Number.NaN, 2 ** 53])(
        'rejects handle state %s',
        (next) => {
            const state: HandleState = { next }

            expect(() => allocateHandle(state)).toThrow(RangeError)
            expect(() => handleSeed(state)).toThrow(RangeError)
        },
    )
})
