import {
    commitHistory,
    redoHistory,
    undoHistory,
    type DocumentHistory,
} from '../document/history'
import { allocateId, type IdState } from '../document/id'
import { type Entity } from '../document/schema'
import {
    type Command,
    type CommandInput,
    type CommandStep,
    type DocumentChanges,
    type NewEntity,
} from './command'

export const IDLE_PROMPT = 'Command:'

/** The running command and the step it is on. */
export interface ActiveCommand {
    readonly command: Command
    readonly step: CommandStep
}

/** The drawing's history, the ID allocation state, the one running command if any, and the latest message for the user. */
export interface CommandSession {
    readonly history: DocumentHistory
    readonly ids: IdState
    readonly active?: ActiveCommand
    readonly message?: string
}

/** A session over the history with no command running; new entities get IDs from `ids`. */
export function createCommandSession(
    history: DocumentHistory,
    ids: IdState,
): CommandSession {
    return { history, ids }
}

/** Gives each new entity the next ID, returning the entities and the allocation state after them. */
function identify(
    creates: readonly NewEntity[],
    ids: IdState,
): { entities: Entity[]; ids: IdState } {
    const entities: Entity[] = []
    let state = ids

    for (const entity of creates) {
        const { id, nextState } = allocateId('entity', state)

        entities.push({ ...entity, id })
        state = nextState
    }

    return { entities, ids: state }
}

/** Commits a command's changes as one undo step and leaves no command running. */
function finishCommand(
    session: CommandSession,
    changes: DocumentChanges | undefined,
): CommandSession {
    const { history, ids } = session

    if (changes === undefined) {
        return { history, ids }
    }

    const { id, revision } = history.document

    try {
        const created = identify(changes.entities?.creates ?? [], ids)

        return {
            history: commitHistory(history, {
                ...changes,
                entities: { ...changes.entities, creates: created.entities },
                documentId: id,
                baseRevision: revision,
            }),
            ids: created.ids,
        }
    } catch (error) {
        // Document rules refuse changes with a RangeError; anything else is a bug.
        const refused = error instanceof RangeError

        if (!refused) {
            throw error
        }

        return { history, ids, message: error.message }
    }
}

/** Ends the running command, committing only what its step keeps on Escape. */
export function escapeCommand(session: CommandSession): CommandSession {
    return finishCommand(session, session.active?.step.kept)
}

/** Starts a command, first ending the running one as Escape does. */
export function startCommand(
    session: CommandSession,
    command: Command,
): CommandSession {
    const ended = escapeCommand(session)
    const step = command.start({ document: ended.history.document })

    return { ...ended, active: { command, step } }
}

/** Passes a point or Enter to the running command's step. */
export function sendInput(
    session: CommandSession,
    input: CommandInput,
): CommandSession {
    const { history, ids, active } = session

    if (active === undefined) {
        return session
    }

    const outcome = active.step.accept(input)

    if (outcome.kind === 'rejected') {
        return { history, ids, active, message: outcome.message }
    }

    if (outcome.kind === 'next') {
        return { history, ids, active: { ...active, step: outcome.step } }
    }

    return finishCommand(session, outcome.changes)
}

/** Whether Undo has a step to take back; it waits while a command runs. */
export function canUndo({ active, history }: CommandSession): boolean {
    return active === undefined && history.undoStack.length > 0
}

/** Whether Redo has an undone step to bring back; it waits while a command runs. */
export function canRedo({ active, history }: CommandSession): boolean {
    return active === undefined && history.redoStack.length > 0
}

/** Takes back the last undo step, if Undo is available. */
export function undoSession(session: CommandSession): CommandSession {
    const { history, ids } = session

    return canUndo(session) ? { history: undoHistory(history), ids } : session
}

/** Brings back the last undone step, if Redo is available. */
export function redoSession(session: CommandSession): CommandSession {
    const { history, ids } = session

    return canRedo(session) ? { history: redoHistory(history), ids } : session
}

/** The running step's prompt, or the idle prompt. */
export function commandPrompt(session: CommandSession): string {
    return session.active?.step.prompt ?? IDLE_PROMPT
}
