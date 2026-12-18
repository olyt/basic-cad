import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'

const CHECKER = fileURLToPath(
    new URL('../../../tools/dxf-check/run.mjs', import.meta.url),
)

/** One entity as ezdxf reads it; LINE geometry has 3D start and end points. */
export interface CheckedEntity {
    readonly type: string
    readonly layer: string
    readonly geometry: Record<string, unknown> | null
}

/** The part of the `dxf:check` report these tests read. */
export interface DxfReport {
    readonly version: string
    readonly current_layer: string
    readonly spaces: readonly {
        readonly name: string
        readonly entities: readonly CheckedEntity[]
    }[]
}

/** Runs `npm run dxf:check` on a file, failing on any structure problem, audit error or repair. */
export function checkDxf(path: string): DxfReport {
    const result = spawnSync(process.execPath, [CHECKER, path], {
        encoding: 'utf8',
    })

    expect(result.status, result.stderr).toBe(0)

    return JSON.parse(result.stdout) as DxfReport
}

/** The entities ezdxf finds in model space. */
export function modelSpace(report: DxfReport): readonly CheckedEntity[] {
    const space = report.spaces.find(({ name }) => name === '*Model_Space')

    expect(space, 'model space').toBeDefined()

    return space!.entities
}
