import type { ModifierKeys } from './input.js'

export interface ShortcutEvent extends ModifierKeys {
  code: string
  repeat?: boolean
  isComposing?: boolean
  defaultPrevented?: boolean
  getModifierState?(name: string): boolean
}

type Release = () => void
type Run = (event: ShortcutEvent) => boolean | void
interface Options {
  scope: string
  when?(event: ShortcutEvent): boolean
}
export interface Shortcut extends Options {
  run: Run
  repeat?: boolean
}
export interface Hold extends Options {
  start(event: ShortcutEvent): Release
}

type Binding = Shortcut | Hold
const flags = { Shift: 1, Alt: 2, Ctrl: 4, Meta: 8 }

function parse(combo: string, mod: 'ctrl' | 'meta' | 'either') {
  const tokens = combo.split('+')
  const name = tokens.pop()!
  if (!name || name === 'key:' || /\s/.test(name)) throw new Error('Invalid shortcut: ' + combo)
  const code = /^[a-z]$/i.test(name) ? 'Key' + name.toUpperCase() : /^\d$/.test(name) ? 'Digit' + name : name
  let mask = 0
  let primary = false
  for (const token of tokens) {
    if (token === 'Mod' && !primary) { primary = true; continue }
    if (!Object.prototype.hasOwnProperty.call(flags, token)) throw new Error('Invalid modifier: ' + token)
    const flag = flags[token as keyof typeof flags]
    if (mask & flag) throw new Error('Repeated modifier: ' + token)
    mask |= flag
  }
  if (primary && (mask & 12)) throw new Error('Mod conflicts with Ctrl or Meta')
  const masks = !primary ? [0] : mod === 'either' ? [4, 8, 12] : [flags[mod === 'ctrl' ? 'Ctrl' : 'Meta']]
  return masks.map(bits => (mask | bits) + ':' + code)
}

/** A per-editor keymap. Scope order is supplied by the host at dispatch time. */
export class Shortcuts {
  private readonly index = new Map<string, Map<string, Binding>>()
  private readonly held = new Map<string, { binding: Hold, release: Release }>()
  private destroyed = false

  constructor(private readonly mod: 'ctrl' | 'meta' | 'either' = 'either') {}

  register(combo: string, binding: Shortcut): Release { return this.add(combo, binding) }
  hold(combo: string, binding: Hold): Release { return this.add(combo, binding) }

  bind(scope: string, actions: Record<string, Run>): Release {
    const stops: Release[] = []
    const dispose = () => stops.forEach(stop => stop())
    try {
      for (const combo of Object.keys(actions)) stops.push(this.register(combo, { scope, run: actions[combo] }))
    } catch (error) {
      dispose()
      throw error
    }
    return dispose
  }

  private add(combo: string, binding: Binding): Release {
    if (this.destroyed) throw new Error('Shortcuts destroyed')
    const keys = parse(combo, this.mod)
    const { scope } = binding
    const map = this.index.get(scope) ?? new Map<string, Binding>()
    if (keys.some(key => map.has(key))) throw new Error('Duplicate shortcut in ' + scope + ': ' + combo)
    this.index.set(scope, map)
    const entry = { ...binding }
    for (const key of keys) map.set(key, entry)
    return () => {
      if (map.get(keys[0]) !== entry) return
      for (const key of keys) map.delete(key)
      if (!map.size) this.index.delete(scope)
      for (const [code, held] of this.held) if (held.binding === entry) this.keyup({ code })
    }
  }

  keydown(event: ShortcutEvent, scopes: readonly string[]): boolean {
    if (this.destroyed || event.defaultPrevented || event.isComposing || event.getModifierState?.('AltGraph')) return false
    const { code, key } = event
    const physical = code || key || ''
    if (this.held.has(physical)) return true
    const mask = (event.shiftKey ? 1 : 0) | (event.altKey ? 2 : 0) | (event.ctrlKey ? 4 : 0) | (event.metaKey ? 8 : 0)
    const prefix = mask + ':'
    for (const scope of scopes) {
      const map = this.index.get(scope)
      const binding = map?.get(prefix + physical) ?? (key ? map?.get(prefix + 'key:' + key) : undefined)
      if (!binding || (binding.when && !binding.when(event))) continue
      if ('start' in binding) {
        if (!event.repeat) {
          const release = binding.start(event)
          if (this.destroyed || (map?.get(prefix + physical) !== binding && map?.get(prefix + 'key:' + key) !== binding)) release()
          else this.held.set(physical, { binding, release })
        }
        return true
      }
      if (event.repeat && !binding.repeat) return true
      if (binding.run(event) !== false) return true
    }
    return false
  }

  keyup(event: Pick<ShortcutEvent, 'code' | 'key'>): boolean {
    const code = event.code || event.key || ''
    const held = this.held.get(code)
    if (!held) return false
    this.held.delete(code)
    held.release()
    return true
  }

  cancel(): void {
    for (const code of Array.from(this.held.keys()).reverse()) this.keyup({ code })
  }

  destroy(): void {
    this.destroyed = true
    this.index.clear()
    this.cancel()
  }
}
