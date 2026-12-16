/** A miss is always null. A hit can be a model object, a detail record or an ID. */
export interface HitTest<Query, Hit> {
  hitTest(query: Query): Hit | null
}

export type HitEntry<Query, Hit> = HitTest<Query, Hit> | {
  source: HitTest<Query, Hit>
  enabled(query: Query): boolean
}

/** Caller order defines priority. All sources receive the same query for this call. */
export class HitGroup<Query, Hit> implements HitTest<Query, Hit> {
  constructor(private readonly entries: readonly HitEntry<Query, Hit>[]) {}

  hitTest(query: Query): Hit | null {
    for (const entry of this.entries) {
      let source: HitTest<Query, Hit>
      if ('hitTest' in entry) source = entry
      else {
        if (!entry.enabled(query)) continue
        source = entry.source
      }
      const hit = source.hitTest(query)
      if (hit !== null) return hit
    }
    return null
  }
}
