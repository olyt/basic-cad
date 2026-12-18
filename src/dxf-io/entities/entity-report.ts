import { type Curve } from '../../geometry/curves/curve'
import { type ReadDxfEntity } from './entity-geometry'
import { subclassNotes } from '../import/import-identities'
import {
    attributeGroups,
    handleKey,
    handleOf,
    ownerGroups,
    unsupportedEntityAttributes,
    type DxfRecord,
} from '../raw/inventory'
import { type DxfIssue } from '../raw/issue'
import { readDxfPolyline, type DxfPolylineContext } from './polylines'
import { readDxfPrimitive } from './primitives'
import { quoted, type DxfToken } from '../raw/tokenize'

export type DxfEntityClassification = 'supported' | 'converted' | 'unsupported'

export interface DxfReportedEntity extends ReadDxfEntity<Curve> {
    readonly classification: DxfEntityClassification
}

interface EntityReportContext extends DxfPolylineContext {
    readonly modelSpaceOwner: string | undefined
}

function readEntity(
    record: DxfRecord,
    context: EntityReportContext,
): ReadDxfEntity<Curve> {
    switch (record.type) {
        case 'LINE':
        case 'CIRCLE':
        case 'ARC':
            return readDxfPrimitive(record, context.references)
        case 'LWPOLYLINE':
            return readDxfPolyline(record, context)
        default:
            return {
                record,
                ...handleOf(record),
                issues: [
                    {
                        kind: 'unsupported',
                        code: 0,
                        line: record.line,
                        message: `Unsupported entity type ${quoted(record.type)}.`,
                    },
                ],
            }
    }
}

function spaceIssues(
    groups: readonly DxfToken[],
    identifiesModelSpace: (value: DxfToken['value']) => boolean,
): DxfIssue[] {
    const last = groups.at(-1)

    if (last === undefined) {
        return []
    }

    if (groups.length === 1 && identifiesModelSpace(last.value)) {
        return []
    }

    return [
        {
            kind: 'unsupported',
            code: last.code,
            line: last.line,
            message: `Group ${last.code} does not identify model space unambiguously.`,
        },
    ]
}

function membershipIssues(
    record: DxfRecord,
    modelSpaceOwner: string | undefined,
) {
    const fields = attributeGroups(record.tokens, [67, 410, 330])
    const owners = ownerGroups(record)
    const misplaced = fields.get(330)![owners.length]

    return [
        ...(misplaced === undefined
            ? []
            : [
                  {
                      kind: 'unsupported' as const,
                      code: 330,
                      line: misplaced.line,
                      message:
                          'A subclass pointer cannot establish model-space ownership.',
                  },
              ]),
        ...spaceIssues(fields.get(67)!, (value) => value === 0),
        ...spaceIssues(
            fields.get(410)!,
            (value) =>
                typeof value === 'string' && value.toUpperCase() === 'MODEL',
        ),
        ...spaceIssues(owners, (value) => {
            const key = handleKey(value)

            return key !== undefined && key === modelSpaceOwner
        }),
    ]
}

function classification(issues: readonly DxfIssue[]): DxfEntityClassification {
    if (issues.some(({ kind }) => kind === 'unsupported')) {
        return 'unsupported'
    }

    return issues.length > 0 ? 'converted' : 'supported'
}

export function reportDxfEntity(
    record: DxfRecord,
    context: EntityReportContext,
): DxfReportedEntity {
    const { value, ...source } = readEntity(record, context)
    const membership = [
        ...membershipIssues(record, context.modelSpaceOwner),
        ...subclassNotes(record),
    ]
    const inModelSpace = membership.length === 0
    const issues = inModelSpace
        ? [...source.issues]
        : [
              ...source.issues.filter(({ kind }) => kind === 'unsupported'),
              ...membership,
          ]
    // A reader or space diagnostic can already explain an unsupported raw group.
    const explained = new Set(issues.map(({ line, code }) => `${line}/${code}`))

    for (const { code, line } of unsupportedEntityAttributes(record)) {
        if (!explained.has(`${line}/${code}`)) {
            issues.push({
                kind: 'unsupported',
                code,
                line,
                message: `Unsupported ${record.type} attribute (group ${code}).`,
            })
        }
    }

    return {
        ...source,
        ...(inModelSpace && value !== undefined && { value }),
        issues,
        classification: classification(issues),
    }
}
