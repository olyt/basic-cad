import { type ChangeSet, type RecordChanges } from '../document/change-set'
import { type DrawingDocument, type Entity } from '../document/schema'
import { type Curve } from '../geometry/curve'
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

/** An entity a command creates; the session gives it an ID when it commits. */
export type NewEntity = Omit<Entity, 'id'>

/** Document edits a command makes; the session targets them at the current document and revision. */
export interface DocumentChanges extends Omit<
    ChangeSet,
    'documentId' | 'baseRevision' | 'entities'
> {
    readonly entities?: Omit<RecordChanges<Entity>, 'creates'> & {
        readonly creates?: readonly NewEntity[]
    }
}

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
    /** Temporary curves that follow the pointer, such as the next segment. */
    preview?(pointer: Vector2): readonly Curve[]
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
