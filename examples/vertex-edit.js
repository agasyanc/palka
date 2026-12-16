import { translateVertex, translateHandle } from 'palka/path'

// Both demos replay the same immutable vertices for every sample of a gesture.
export function vertexEdit(targets, part, apply, record) {
  const update = (id, fields) => ({kind:'update', id, fields})
  const original = targets.map(({id,...fields}) => update(id,fields))
  let changes
  return {
    apply(delta, {alt,shift}) {
      if (delta.is_zero) {
        if (changes) apply(original)
        changes = undefined
        return
      }
      changes = targets.map(v => update(v.id,part === 'anchor'
        ? translateVertex(v,delta,{keepHandlesFixed:alt})
        : translateHandle(v,part,delta,{mode:alt ? 'free' : v.mode, angleStep:shift ? Math.PI/4 : undefined})))
      apply(changes)
    },
    commit() { if (changes) record(changes,original) },
    cancel() { if (changes) apply(original) }
  }
}
