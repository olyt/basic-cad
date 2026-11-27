export interface HandleState {
    // The next unused handle, which $HANDSEED names.
    readonly next: number
}

/** Rejects states that cannot name a DXF handle; 0 means "no handle". */
function checkedNext(state: HandleState): number {
    const valid = Number.isSafeInteger(state.next) && state.next >= 1

    if (!valid) {
        throw new RangeError('Handle state must be a positive safe integer.')
    }

    return state.next
}

/** Formats a handle as uppercase hexadecimal without leading zeros. */
function hex(handle: number): string {
    return handle.toString(16).toUpperCase()
}

/** Starts a fresh drawing's handles at 1. */
export function createHandleState(): HandleState {
    return { next: 1 }
}

/** Returns the next handle and the state after it. */
export function allocateHandle(state: HandleState): {
    readonly handle: string
    readonly nextState: HandleState
} {
    const next = checkedNext(state)

    // The last safe integer stays free so $HANDSEED can still exceed every handle.
    if (next === Number.MAX_SAFE_INTEGER) {
        throw new RangeError('DXF handles are exhausted.')
    }

    return { handle: hex(next), nextState: { next: next + 1 } }
}

/** The $HANDSEED value: the next unused handle, above every allocated one. */
export function handleSeed(state: HandleState): string {
    return hex(checkedNext(state))
}
