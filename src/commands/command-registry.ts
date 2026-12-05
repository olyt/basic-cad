import { type Command } from './command'

/** The registered commands, found by name or alias in any letter case. */
export interface CommandRegistry {
    readonly commands: readonly Command[]
    find(typed: string): Command | undefined
}

/** The key a name, alias or typed text is matched by. */
function commandKey(text: string): string {
    return text.toUpperCase()
}

/** Indexes a command by its name and alias. */
function addKeys(index: Map<string, Command>, command: Command): void {
    for (const key of [command.name, command.alias].map(commandKey)) {
        // Space ends typed input, so a key with whitespace could never be typed.
        const typable = /^\S+$/.test(key)

        if (!typable) {
            throw new RangeError(
                `Command name and alias need text without spaces: "${key}".`,
            )
        }

        if (index.has(key)) {
            throw new RangeError(
                `Command name or alias "${key}" is already registered.`,
            )
        }

        index.set(key, command)
    }
}

/** Builds the registry from the command list. */
export function createCommandRegistry(
    commands: readonly Command[],
): CommandRegistry {
    const index = new Map<string, Command>()

    commands.forEach((command) => addKeys(index, command))

    return { commands, find: (typed) => index.get(commandKey(typed)) }
}
