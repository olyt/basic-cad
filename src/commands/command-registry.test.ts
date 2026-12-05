import { describe, expect, it } from 'vitest'
import { type Command } from './command'
import { createCommandRegistry } from './command-registry'

/** A command that only has a name and alias. */
function command(name: string, alias: string): Command {
    return {
        name,
        alias,
        start: () => ({ prompt: '', accept: () => ({ kind: 'done' }) }),
    }
}

const line = command('Line', 'L')
const polyline = command('Pline', 'PL')

describe('command registry', () => {
    it('finds a command by its name or alias in any letter case', () => {
        const registry = createCommandRegistry([line, polyline])

        expect(registry.find('Line')).toBe(line)
        expect(registry.find('line')).toBe(line)
        expect(registry.find('l')).toBe(line)
        expect(registry.find('PL')).toBe(polyline)
        expect(registry.find('pLiNe')).toBe(polyline)
    })

    it('finds nothing for unknown or partial text', () => {
        const registry = createCommandRegistry([line, polyline])

        expect(registry.find('')).toBeUndefined()
        expect(registry.find('Lin')).toBeUndefined()
        expect(registry.find('P')).toBeUndefined()
        expect(registry.find('circle')).toBeUndefined()
    })

    it('lists the commands in registration order', () => {
        expect(createCommandRegistry([polyline, line]).commands).toEqual([
            polyline,
            line,
        ])
    })

    it('refuses a name or alias that is already registered in any case', () => {
        expect(() =>
            createCommandRegistry([line, command('LINE', 'LN')]),
        ).toThrow(/"LINE" is already registered/)
        expect(() =>
            createCommandRegistry([line, command('Lasso', 'l')]),
        ).toThrow(/"L" is already registered/)
        expect(() => createCommandRegistry([command('Pan', 'pan')])).toThrow(
            /"PAN" is already registered/,
        )
    })

    it('refuses a name or alias that cannot be typed', () => {
        expect(() => createCommandRegistry([command('', 'E')])).toThrow(
            RangeError,
        )
        expect(() => createCommandRegistry([command('Zoom', '')])).toThrow(
            RangeError,
        )
        expect(() =>
            createCommandRegistry([command('Zoom Extents', 'ZE')]),
        ).toThrow(/without spaces/)
        expect(() => createCommandRegistry([command('Move', 'M\t')])).toThrow(
            /without spaces/,
        )
    })
})
