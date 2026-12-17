import type { MatrixData } from 'palka/geometry'

/** Opt in only when renderBatch applies each leaf's local matrix itself. */
export interface LocalBatch {
  readonly batchTransforms: 'local'
}

export function acceptsTransform(handler: Partial<LocalBatch>, m: MatrixData): boolean {
  return handler.batchTransforms === 'local' ||
    (m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.tx === 0 && m.ty === 0)
}
