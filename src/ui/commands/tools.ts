import { type Component } from 'vue'
import { type Command } from '@/commands/command'
import { createCommandRegistry } from '@/commands/command-registry'
import { eraseCommand } from '@/commands/erase-command'
import { lineCommand } from '@/commands/line-command'
import { plineCommand } from '@/commands/pline-command'
import { rectangleCommand } from '@/commands/rectangle-command'
import EraseIcon from '@/ui/icons/EraseIcon.vue'
import LineIcon from '@/ui/icons/LineIcon.vue'
import PlineIcon from '@/ui/icons/PlineIcon.vue'
import RectangleIcon from '@/ui/icons/RectangleIcon.vue'

/** A command and its toolbar icon. */
export interface Tool {
    readonly command: Command
    readonly icon: Component
}

/** The toolbar's tools in order. */
export const TOOLS: readonly Tool[] = [
    { command: lineCommand, icon: LineIcon },
    { command: plineCommand, icon: PlineIcon },
    { command: rectangleCommand, icon: RectangleIcon },
    { command: eraseCommand, icon: EraseIcon },
]

/** The toolbar's commands, found by the name or alias typed at the command line. */
export const COMMANDS = createCommandRegistry(
    TOOLS.map(({ command }) => command),
)
