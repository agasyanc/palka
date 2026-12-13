export interface OperationTargets<T, S = T> {
  readonly direct: T[]
  readonly affected: S[]
}

/** One operation, in first-seen order. Dependencies expand only the affected set. */
export class TargetResolver<T, S = T> {
  constructor(
    private readonly affectedBy: (target: T) => Iterable<S>,
    private readonly dependencies?: (state: S) => Iterable<S>
  ) {}

  resolve(items: Iterable<T>): OperationTargets<T, S> {
    const direct = [...new Set(items)]
    const affected = new Set<S>()
    for (const target of direct) {
      for (const state of this.affectedBy(target)) affected.add(state)
    }
    // Set iteration visits newly added states once, including across cycles.
    if (this.dependencies) {
      for (const state of affected) {
        for (const next of this.dependencies(state)) affected.add(next)
      }
    }
    return { direct, affected: [...affected] }
  }
}
