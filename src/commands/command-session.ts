import { commitHistory, type DocumentHistory } from '../document/history'
import {
    type Command,
    type CommandInput,
    type CommandStep,
    type DocumentChanges,
} from './command'

export const IDLE_PROMPT = 'Command:'

/** The running command and the step it is on. */
export interface ActiveCommand {
    readonly command: Command
    readonly step: CommandStep
}

/** The drawing's history, the one running command if any, and the latest message for the user. */
export interface CommandSession {
    readonly history: DocumentHistory
    readonly active?: ActiveCommand
    readonly message?: string
}

/** A session over the history with no command running. */
export function createCommandSession(history: DocumentHistory): CommandSession {
    return { history }
}

/** Commits a command's changes as one undo step and leaves no command running. */
function finishCommand(
    history: DocumentHistory,
    changes: DocumentChanges | undefined,
): CommandSession {
    if (changes === undefined) {
        return { history }
    }

    const { id, revision } = history.document

    try {
        return {
            history: commitHistory(history, {
                ...changes,
                documentId: id,
                baseRevision: revision,
            }),
        }
    } catch (error) {
        // Document rules refuse changes with a RangeError; anything else is a bug.
        const refused = error instanceof RangeError

        if (!refused) {
            throw error
        }

        return { history, message: error.message }
    }
}

/** Ends the running command, committing only what its step keeps on Escape. */
export function escapeCommand(session: CommandSession): CommandSession {
    return finishCommand(session.history, session.active?.step.kept)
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
    const { history, active } = session

    if (active === undefined) {
        return session
    }

    const outcome = active.step.accept(input)

    if (outcome.kind === 'rejected') {
        return { history, active, message: outcome.message }
    }

    if (outcome.kind === 'next') {
        return { history, active: { ...active, step: outcome.step } }
    }

    return finishCommand(history, outcome.changes)
}

/** The running step's prompt, or the idle prompt. */
export function commandPrompt(session: CommandSession): string {
    return session.active?.step.prompt ?? IDLE_PROMPT
}
