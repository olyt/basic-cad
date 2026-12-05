import { type ChangeSet } from '../document/change-set'
import { type DrawingDocument } from '../document/schema'
import { type Vector2 } from '../geometry/vector'

export type CommandInputKind = 'point' | 'enter'

export type CommandOutcomeKind = 'next' | 'done' | 'rejected'

interface InputOf<Kind extends CommandInputKind> {
    readonly kind: Kind
}

export interface PointInput extends InputOf<'point'> {
    readonly point: Vector2
}

export type CommandInput = PointInput | InputOf<'enter'>

/** Document edits a command makes; the session targets them at the current document and revision. */
export type DocumentChanges = Omit<ChangeSet, 'documentId' | 'baseRevision'>

interface OutcomeOf<Kind extends CommandOutcomeKind> {
    readonly kind: Kind
}

/** The command moves on to its next step. */
export interface NextStep extends OutcomeOf<'next'> {
    readonly step: CommandStep
}

/** The command ends; its changes, if any, become one undo step. */
export interface CommandDone extends OutcomeOf<'done'> {
    readonly changes?: DocumentChanges
}

/** The input is refused; the command stays on the same step and shows the message. */
export interface InputRejected extends OutcomeOf<'rejected'> {
    readonly message: string
}

export type CommandOutcome = NextStep | CommandDone | InputRejected

/** One state of a running command. */
export interface CommandStep {
    readonly prompt: string
    /** What Escape commits. Without it, Escape discards the command's work. */
    readonly kept?: DocumentChanges
    accept(input: CommandInput): CommandOutcome
}

/** What a command sees when it starts. */
export interface CommandContext {
    readonly document: DrawingDocument
}

/** A command the user starts by its name or alias. */
export interface Command {
    readonly name: string
    readonly alias: string
    start(context: CommandContext): CommandStep
}
