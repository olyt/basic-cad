import {
    commitHistory,
    redoHistory,
    undoHistory,
    type DocumentHistory,
} from '../document/history/history'
import { allocateId, type EntityId, type IdState } from '../document/model/id'
import { type Entity } from '../document/model/schema'
import { type Vector2 } from '../geometry/math/vector'
import {
    type Command,
    type CommandInput,
    type CommandOutcome,
    type CommandStep,
    type DocumentChanges,
    type NewEntity,
} from './command'

export const IDLE_PROMPT = 'Command:'
export const READ_ONLY_MESSAGE = 'This drawing is read-only.'

/** The running command and the step it is on. */
export interface ActiveCommand {
    readonly command: Command
    /** Shared across steps, fresh even when the same command starts again. */
    readonly run: { readonly previousPoint?: Vector2 }
    readonly step: CommandStep
}

/** A command and what it answered on starting or on input. */
interface CommandResult {
    readonly command: Command
    readonly outcome: CommandOutcome
}

/** An input a step accepted, and what it answered. */
interface AcceptedInput {
    readonly input: CommandInput
    readonly outcome: CommandOutcome
}

/** The drawing's history, the ID allocation state, whether the drawing can only be viewed, the selected entities, the last accepted point and started command, the one running command if any, and the latest message for the user. */
export interface CommandSession {
    readonly history: DocumentHistory
    readonly ids: IdState
    readonly readOnly: boolean
    readonly selection: readonly EntityId[]
    readonly lastPoint?: Vector2
    readonly lastCommand?: Command
    readonly active?: ActiveCommand
    readonly message?: string
}

/** A session over the history with nothing selected and no command running; new entities get IDs from `ids`. */
export function createCommandSession(
    history: DocumentHistory,
    ids: IdState,
): CommandSession {
    return { history, ids, readOnly: false, selection: [] }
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

/** Runs the command's next step, commits what it is done with, or shows why it refused. */
function applyOutcome(
    session: CommandSession,
    { command, outcome }: CommandResult,
): CommandSession {
    if (outcome.kind === 'rejected') {
        return { ...session, message: outcome.message }
    }

    if (outcome.kind === 'next') {
        const run = session.active?.run ?? { previousPoint: session.lastPoint }

        return { ...session, active: { command, run, step: outcome.step } }
    }

    return finishCommand(session, outcome.changes)
}

/** Starts a command on the selection, first ending the running one as Escape does. The selection is handed over and cleared. A read-only drawing refuses every command. */
export function startCommand(
    session: CommandSession,
    command: Command,
): CommandSession {
    if (session.readOnly) {
        return { ...session, message: READ_ONLY_MESSAGE }
    }

    const ended = escapeCommand(session)
    const outcome = command.start({
        document: ended.history.document,
        selection: ended.selection,
    })
    const started = { ...ended, lastCommand: command, selection: [] }

    return applyOutcome(started, { command, outcome })
}

/** Remembers the accepted point, or the one an option such as Undo goes back to, and clears the last message. */
function acceptInput(
    session: CommandSession,
    { input, outcome }: AcceptedInput,
): CommandSession {
    const base = outcome.kind === 'next' ? outcome.step.base : undefined
    const point = input.kind === 'point' ? input.point : base
    const lastPoint =
        outcome.kind === 'next' && outcome.restorePreviousPoint
            ? session.active?.run.previousPoint
            : (point ?? session.lastPoint)

    return { ...session, lastPoint, message: undefined }
}

/** Passes a point, an option or Enter to the running command's step. */
export function sendInput(
    session: CommandSession,
    input: CommandInput,
): CommandSession {
    const { active } = session

    if (active === undefined) {
        return session
    }

    const outcome = active.step.accept(input)
    const refused = outcome.kind === 'rejected'
    const accepted = refused
        ? session
        : acceptInput(session, { input, outcome })

    return applyOutcome(accepted, { command: active.command, outcome })
}

/** Replaces the selection while no command runs, and clears the last message. */
export function selectEntities(
    session: CommandSession,
    selection: readonly EntityId[],
): CommandSession {
    if (session.active !== undefined) {
        return session
    }

    return { ...session, selection, message: undefined }
}

/** Whether Undo has a step to take back; it waits while a command runs. */
export function canUndo({ active, history }: CommandSession): boolean {
    return active === undefined && history.undoStack.length > 0
}

/** Whether Redo has an undone step to bring back; it waits while a command runs. */
export function canRedo({ active, history }: CommandSession): boolean {
    return active === undefined && history.redoStack.length > 0
}

/** Takes back the last undo step, if Undo is available, and clears the selection. */
export function undoSession(session: CommandSession): CommandSession {
    if (!canUndo(session)) {
        return session
    }

    return {
        ...session,
        history: undoHistory(session.history),
        selection: [],
        message: undefined,
    }
}

/** Brings back the last undone step, if Redo is available, and clears the selection. */
export function redoSession(session: CommandSession): CommandSession {
    if (!canRedo(session)) {
        return session
    }

    return {
        ...session,
        history: redoHistory(session.history),
        selection: [],
        message: undefined,
    }
}

/** The running step's prompt with its options, as in "Specify next point or [Close/Undo]:", or the idle prompt. */
export function commandPrompt({ active }: CommandSession): string {
    if (active === undefined) {
        return IDLE_PROMPT
    }

    const { prompt, options = [] } = active.step
    const names = options.map(({ name }) => name).join('/')

    return names === '' ? prompt : prompt.replace(/:$/, ` or [${names}]:`)
}
