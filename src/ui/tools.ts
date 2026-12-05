import { type Component } from 'vue'
import { type Command } from '../commands/command'
import { lineCommand } from '../commands/line-command'
import LineIcon from './icons/LineIcon.vue'

/** A command and its toolbar icon. */
export interface Tool {
    readonly command: Command
    readonly icon: Component
}

/** The toolbar's tools in order. */
export const TOOLS: readonly Tool[] = [{ command: lineCommand, icon: LineIcon }]
