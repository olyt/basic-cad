import {
    type ChangeSet,
    type RecordChanges,
} from '../document/changes/change-set'
import { type EntityId } from '../document/model/id'
import { type DrawingDocument, type Entity } from '../document/model/schema'
import { type Curve } from '../geometry/curves/curve'
import { type Vector2 } from '../geometry/math/vector'

export type CommandInputKind = 'point' | 'enter' | 'option'

export type CommandOutcomeKind = 'next' | 'done' | 'rejected'

interface InputOf<Kind extends CommandInputKind> {
    readonly kind: Kind
}

export interface PointInput extends InputOf<'point'> {
    readonly point: Vector2
}

/** A choice a step offers besides a point, typed by its key or its name in any letter case. */
export interface CommandOption {
    readonly name: string
    readonly key: string
}

/** One of the options the step offers. */
export interface OptionInput extends InputOf<'option'> {
    readonly option: CommandOption
}

export type CommandInput = PointInput | OptionInput | InputOf<'enter'>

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
    /** Undo has taken back every point accepted by this command. */
    readonly restorePreviousPoint?: boolean
}

/** The command ends; its changes, if any, become one undo step. */
export interface CommandDone extends OutcomeOf<'done'> {
    readonly changes?: DocumentChanges
}

/** The input is refused with a message; the command stays on the same step, or doesn't run when refused at start. */
export interface InputRejected extends OutcomeOf<'rejected'> {
    readonly message: string
}

export type CommandOutcome = NextStep | CommandDone | InputRejected

/** One state of a running command. */
export interface CommandStep {
    readonly prompt: string
    /** What can be typed besides a point; the command line lists the names after the prompt. */
    readonly options?: readonly CommandOption[]
    /** The point the next one is drawn from, once there is one; ortho mode locks the pointer to its axes. */
    readonly base?: Vector2
    /** What Escape commits. Without it, Escape discards the command's work. */
    readonly kept?: DocumentChanges
    accept(input: CommandInput): CommandOutcome
    /** Temporary curves that follow the pointer, such as the next segment. */
    preview?(pointer: Vector2): readonly Curve[]
}

/** What a command sees when it starts: the drawing and the selected entities. */
export interface CommandContext {
    readonly document: DrawingDocument
    readonly selection: readonly EntityId[]
}

/** A command the user starts by its name or alias. Starting gives its first step, or ends or refuses it at once. */
export interface Command {
    readonly name: string
    readonly alias: string
    start(context: CommandContext): CommandOutcome
}
