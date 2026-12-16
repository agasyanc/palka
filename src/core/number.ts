export interface NumberConstraint {
  min?: number
  max?: number
  round?: 'nearest' | 'floor' | 'ceil' | 'trunc'
  /** Multiples of this positive step, measured from zero. */
  step?: number
}

/** Round once, then enforce inclusive output bounds. No rounding by default. */
export function numberConstraint({ min, max, step, round }: NumberConstraint): (value: number) => number {
  const low = min ?? -Infinity, high = max ?? Infinity
  if ((min !== undefined && !Number.isFinite(min)) || (max !== undefined && !Number.isFinite(max)) || low > high) {
    throw new RangeError('Invalid number bounds')
  }
  if (step !== undefined && (!Number.isFinite(step) || step <= 0)) throw new RangeError('Invalid number step')
  let quantize: ((value: number) => number) | undefined
  switch (round ?? (step === undefined ? undefined : 'nearest')) {
    case undefined: break
    case 'nearest': quantize = Math.round; break
    case 'floor': quantize = Math.floor; break
    case 'ceil': quantize = Math.ceil; break
    case 'trunc': quantize = Math.trunc; break
    default: throw new RangeError('Invalid rounding mode')
  }
  const unit = step ?? 1
  return value => {
    if (!Number.isFinite(value)) throw new RangeError('Expected a finite number')
    if (quantize) {
      let scaled = value / unit
      // Decimal steps can move a boundary by one floating-point rounding error.
      if (unit !== 1 && Math.abs(scaled) < 1 / Number.EPSILON) {
        const boundary = Math.round(scaled * 2) / 2
        if (Math.abs(scaled - boundary) <= Number.EPSILON * Math.abs(scaled)) scaled = boundary
      }
      value = quantize(scaled) * unit
      if (!Number.isFinite(value)) throw new RangeError('Number constraint overflow')
    }
    const result = Math.max(low, Math.min(high, value))
    return result === 0 ? 0 : result
  }
}

/** A relative change is always measured from the beginning of the edit. */
export type NumberChange =
  | { readonly type: 'set', readonly value: number }
  | { readonly type: 'add', readonly delta: number }
  | { readonly type: 'multiply', readonly factor: number }

export type NumberValue = number | 'mixed' | null

const literal = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?'
const expression = new RegExp(`^(${literal})([+*/-])(${literal})$`)
const operand = new RegExp(`^(=|[+*/]=?|-=)?\\s*(${literal})$`)

/** One literal, one binary operation, or an edit such as +=5, *2, /=3. */
export function parseNumberExpression(text: string, relativeMinus = false): NumberChange | null {
  const raw = text.trim()
  const binary = expression.exec(raw)
  if (binary) {
    const a = Number(binary[1]), b = Number(binary[3])
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null
    const value = binary[2] === '+' ? a + b : binary[2] === '-' ? a - b :
      binary[2] === '*' ? a * b : a / b
    return Number.isFinite(value) ? { type: 'set', value } : null
  }

  const match = operand.exec(raw)
  if (!match) return null
  const value = Number(match[2])
  if (!Number.isFinite(value)) return null
  switch (match[1]?.[0]) {
    case '+': return { type: 'add', delta: value }
    case '-': return { type: 'add', delta: -value }
    case '*': return { type: 'multiply', factor: value }
    case '/': return Number.isFinite(1 / value) ? { type: 'multiply', factor: 1 / value } : null
  }
  if (relativeMinus && raw.startsWith('-')) return { type: 'add', delta: value }
  return { type: 'set', value }
}

/** Returns null for a non-finite result, including overflow on a single target. */
export function applyNumberChange(start: number, change: NumberChange): number | null {
  const result = change.type === 'set' ? change.value :
    change.type === 'add' ? start + change.delta : start * change.factor
  return Number.isFinite(result) ? result : null
}

export interface NumberEditOptions {
  value?: NumberValue
  /** Interpret -5 as subtraction for a mixed selection. Use =-5 to set a negative value. */
  relativeMinusWhenMixed?: boolean
}

/** DOM-free edit session. The caller owns text, target snapshots and history. */
export class NumberEdit {
  private start: NumberValue = null
  private pending: NumberChange | null = null
  private active = false
  private readonly relativeMinusWhenMixed: boolean

  constructor(options: NumberEditOptions = {}) {
    this.relativeMinusWhenMixed = options.relativeMinusWhenMixed ?? false
    this.sync(options.value ?? null)
  }

  get editing() { return this.active }
  get change() { return this.pending }
  get value(): NumberValue {
    if (!this.pending) return this.start
    if (this.pending.type === 'set') return this.pending.value
    if (this.start === 'mixed') return 'mixed'
    return applyNumberChange(this.start ?? 0, this.pending)
  }

  /** Refuse model refreshes during an edit so callers can retain the draft. */
  sync(value: NumberValue): boolean {
    if (this.active) return false
    if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError('Expected a finite value')
    this.start = value
    return true
  }

  begin() { this.active = true }

  preview(input: string | NumberChange): NumberChange | null {
    this.begin()
    const change = typeof input === 'string'
      ? parseNumberExpression(input, this.start === 'mixed' && this.relativeMinusWhenMixed)
      : input
    this.pending = change && applyNumberChange(typeof this.start === 'number' ? this.start : 0, change) !== null
      ? change : null
    return this.pending
  }

  /** Accumulate arrow or pointer steps. Keep mixed values relative. */
  step(delta: number): NumberChange | null {
    if (this.pending?.type === 'set') return this.preview({ type: 'set', value: this.pending.value + delta })
    if (this.pending?.type === 'multiply') {
      const current = this.value
      if (typeof current !== 'number') return null
      return this.preview({ type: 'set', value: current + delta })
    }
    return this.preview({ type: 'add', delta: (this.pending?.delta ?? 0) + delta })
  }

  /** Invalid drafts cannot commit. The host can correct the draft or cancel it. */
  commit(): NumberChange | null {
    const change = this.pending
    if (change) {
      this.start = this.value
      this.cancel()
    }
    return change
  }

  cancel(): NumberValue {
    this.pending = null
    this.active = false
    return this.start
  }
}
