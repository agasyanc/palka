/** Shared by the standalone properties and animation entries. */
export function mixNumber(a: number, b: number, t: number): number {
  return a * (1 - t) + b * t
}

// Each standalone bundle has its own function instance.
const linear = Symbol.for('palka.mixNumber')
Object.defineProperty(mixNumber, linear, { value: (from: number, to: number) => to - from })

export function linearDerivative<V>(mix: (from: V, to: V, progress: number) => V) {
  const marker = (mix as { [linear]?: true | ((from: V, to: V) => V) })[linear]
  return typeof marker === 'function' ? marker : undefined
}

export function isLinear(mix: object): boolean { return linear in mix }
