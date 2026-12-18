import { type DxfIssueKind } from '../raw/issue'

export interface DxfImportNote {
    readonly kind: DxfIssueKind | 'metadata'
    readonly message: string
    readonly line?: number
    readonly code?: number
    readonly handle?: string
    readonly recordType?: string
    readonly vertex?: number
}
