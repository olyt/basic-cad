import { type Command } from './command'

const NOTHING_SELECTED_MESSAGE = 'Select something to erase first.'

/** ERASE: deletes the selected entities as one undo step; with nothing selected it only says so. */
export const eraseCommand: Command = {
    name: 'Erase',
    alias: 'E',
    start: ({ selection }) =>
        selection.length === 0
            ? { kind: 'rejected', message: NOTHING_SELECTED_MESSAGE }
            : { kind: 'done', changes: { entities: { deletes: selection } } },
}
