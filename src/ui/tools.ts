import { type Component } from 'vue'
import { type Command } from '../commands/command'
import { createCommandRegistry } from '../commands/command-registry'
import { lineCommand } from '../commands/line-command'
import LineIcon from './icons/LineIcon.vue'

/** A command and its toolbar icon. */
export interface Tool {
    readonly command: Command
    readonly icon: Component
}

/** The toolbar's tools in order. */
export const TOOLS: readonly Tool[] = [{ command: lineCommand, icon: LineIcon }]

/** The toolbar's commands, found by the name or alias typed at the command line. */
export const COMMANDS = createCommandRegistry(
    TOOLS.map(({ command }) => command),
)
