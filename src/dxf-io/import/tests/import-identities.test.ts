import { describe, expect, it } from 'vitest'
import { qualifyRecordIdentities, subclassNotes } from '../import-identities'
import { records } from '../../raw/inventory'
import { tokenizeDxf } from '../../raw/tokenize'

function tokens(source: string) {
    const result = tokenizeDxf(source + '0\nEOF\n')

    if (result.kind === 'error') {
        throw new Error(result.message)
    }

    return result.tokens
}

function section(name: string, body: string) {
    return `0\nSECTION\n2\n${name}\n${body}0\nENDSEC\n`
}

describe('source identity qualification', () => {
    it('finds a duplicate handle across sections using hexadecimal identity', () => {
        const entities = section('ENTITIES', '0\nLINE\n5\nab\n')
        const tables = section('TABLES', '0\nDIMSTYLE\n105\n00AB\n')
        const notes = qualifyRecordIdentities(tokens(entities + tables))

        expect(notes).toEqual([
            expect.objectContaining({
                kind: 'unsupported',
                recordType: 'DIMSTYLE',
                handle: '00AB',
                code: 105,
                line: 17,
            }),
        ])
        expect(notes[0]?.message).toContain('line 7')
    })

    it.each(['0000', 'x2', '10000000000000000', '', '  AB'])(
        'rejects a malformed source handle %j',
        (handle) => {
            const input = tokens(section('ENTITIES', `0\nLINE\n5\n${handle}\n`))

            expect(qualifyRecordIdentities(input)).toEqual([
                expect.objectContaining({
                    code: 5,
                    line: 7,
                    recordType: 'LINE',
                }),
            ])
        },
    )

    it('distinguishes adjacent full-width handles', () => {
        const input = tokens(
            section(
                'ENTITIES',
                '0\nLINE\n5\nFFFFFFFFFFFFFFFE\n0\nARC\n5\nFFFFFFFFFFFFFFFF\n',
            ),
        )

        expect(qualifyRecordIdentities(input)).toEqual([])
    })

    it('keeps data handles, extension payload and absent identifiers out of the physical handle index', () => {
        const header = section('HEADER', '9\n$HANDSEED\n5\nAB\n')
        const tables = section(
            'TABLES',
            '0\nDIMSTYLE\n105\nA1\n100\nAcDbDimStyleTableRecord\n5\nAB\n',
        )
        const entities = section(
            'ENTITIES',
            '0\nLINE\n102\n{APP\n5\nAB\n102\nAPP}\n0\nCIRCLE\n5\nAB\n',
        )
        const objects = section(
            'OBJECTS',
            '0\nXRECORD\n5\nCD\n100\nAcDbXrecord\n5\nAB\n',
        )

        expect(
            qualifyRecordIdentities(
                tokens(header + tables + entities + objects),
            ),
        ).toEqual([])
    })

    it('rejects a record declaring two different handles', () => {
        const input = tokens(section('ENTITIES', '0\nLINE\n5\nAB\n5\nCD\n'))

        expect(qualifyRecordIdentities(input)).toEqual([
            expect.objectContaining({ code: 5, line: 9, recordType: 'LINE' }),
        ])
    })

    it('reports unknown table subclasses with the outer record handle', () => {
        const input = tokens(
            section(
                'TABLES',
                '0\nLAYER\n5\nAB\n100\nAcDbSymbolTableRecord\n100\nCustomLayer\n',
            ),
        )

        expect(qualifyRecordIdentities(input)).toEqual([
            expect.objectContaining({
                recordType: 'LAYER',
                handle: 'AB',
                line: 11,
                code: 100,
            }),
        ])
    })

    it('accepts the ARC class chain while reporting a custom subclass and a misplaced handle', () => {
        const record = Array.from(
            records(
                tokens(
                    '0\nARC\n102\n{APP\n100\nCustom\n102\n}\n100\nAcDbEntity\n100\nAcDbCircle\n100\nAcDbArc\n100\nCustom\n5\nEE\n',
                ),
            ),
        )[0]!

        expect(
            subclassNotes(record).map(({ code, line }) => [code, line]),
        ).toEqual([
            [100, 15],
            [5, 17],
        ])
    })
})
