import {
    commitHistory,
    redoHistory,
    undoHistory,
    type DocumentHistory,
} from '../document/history'
import { allocateId, type IdState } from '../document/id'
import { type Entity } from '../document/schema'
import { type Vector2 } from '../geometry/vector'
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

/** The drawing's history, the ID allocation state, the last accepted point and started command, the one running command if any, and the latest message for the user. */
export interface CommandSession {
    readonly history: DocumentHistory
    readonly ids: IdState
    readonly lastPoint?: Vector2
    readonly lastCommand?: Command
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
    const ended = { ...session, active: undefined, message: undefined }

    if (changes === undefined) {
        return ended
    }

    const { id, revision } = history.document

    try {
        const created = identify(changes.entities?.creates ?? [], ids)

        return {
            ...ended,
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

        return { ...ended, message: error.message }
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

    return { ...ended, lastCommand: command, active: { command, step } }
}

/** Passes a point or Enter to the running command's step. */
export function sendInput(
    session: CommandSession,
    input: CommandInput,
): CommandSession {
    const { active } = session

    if (active === undefined) {
        return session
    }

    const outcome = active.step.accept(input)

    if (outcome.kind === 'rejected') {
        return { ...session, message: outcome.message }
    }

    const lastPoint = input.kind === 'point' ? input.point : session.lastPoint
    const accepted = { ...session, lastPoint, message: undefined }

    if (outcome.kind === 'next') {
        return { ...accepted, active: { ...active, step: outcome.step } }
    }

    return finishCommand(accepted, outcome.changes)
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
    if (!canUndo(session)) {
        return session
    }

    return {
        ...session,
        history: undoHistory(session.history),
        message: undefined,
    }
}

/** Brings back the last undone step, if Redo is available. */
export function redoSession(session: CommandSession): CommandSession {
    if (!canRedo(session)) {
        return session
    }

    return {
        ...session,
        history: redoHistory(session.history),
        message: undefined,
    }
}

/** The running step's prompt, or the idle prompt. */
export function commandPrompt(session: CommandSession): string {
    return session.active?.step.prompt ?? IDLE_PROMPT
}
