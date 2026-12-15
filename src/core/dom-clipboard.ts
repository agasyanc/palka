import { ClipboardData } from 'palka/clipboard'
import { keyboardFocus, type DomKeyboardOptions } from 'palka/dom'

export type ClipboardFocus = 'surface' | 'text'
type Output = (transfer: DataTransfer, focus: ClipboardFocus, event: ClipboardEvent) => boolean

export interface DomClipboardOptions {
  textInput?: DomKeyboardOptions['textInput']
  copy?: Output
  cut?: Output
  paste?(data: ClipboardData, focus: ClipboardFocus, event: ClipboardEvent): boolean
}

const owners = new WeakSet<EventTarget>()
const basic = new Set(['text/plain', 'text/html', 'image/png'])

function contents(blob: Blob, type: string) {
  return /^(text\/|image\/svg\+xml$)|[+/]json$/.test(type) ? blob.text() : blob.arrayBuffer()
}

/** Optional browser bridge. Events are scoped to a focusable editor and its text buffer. */
export class DomClipboard {
  private lifetime?: AbortController

  constructor(private readonly root: HTMLElement | SVGElement, private readonly options: DomClipboardOptions) {}

  /** Snapshot strings and File references while the event's data store is readable. */
  static fromTransfer(transfer: DataTransfer): ClipboardData {
    const data = new ClipboardData()
    for (const type of transfer.types) {
      if (type && type !== 'Files') data.set(type, transfer.getData(type))
    }
    const add = (file: File | null) => {
      if (file?.type && !data.has(file.type)) data.set(file.type, () => contents(file, file.type))
    }
    for (const file of Array.from(transfer.files)) add(file)
    for (const item of Array.from(transfer.items)) {
      if (item.kind === 'file' && (!item.type || !data.has(item.type))) add(item.getAsFile())
    }
    return data
  }

  /** Read one logical item. Never combine representations from different items. */
  static async read(): Promise<ClipboardData> {
    const system = globalThis.navigator?.clipboard
    const data = new ClipboardData()
    if (system?.read) {
      const [item] = await system.read()
      for (const type of item?.types ?? []) {
        data.set(type, async () => contents(await item.getType(type), type))
      }
      return data
    }
    if (system?.readText) return data.set('text/plain', await system.readText())
    throw new Error('Clipboard reading is unavailable')
  }

  /** Call during user activation. A failed transfer rejects, including permission errors. */
  static async write(data: ClipboardData): Promise<void> {
    const system = globalThis.navigator?.clipboard
    if (system?.write && typeof ClipboardItem !== 'undefined') {
      const entries: Record<string, Promise<Blob>> = Object.create(null)
      for (const type of data.types) {
        if (!(ClipboardItem.supports?.(type) ?? basic.has(type))) continue
        const result = data.get(type).then(value => {
          if (value === null) throw new Error('Missing clipboard representation: ' + type)
          return new Blob([value], { type })
        })
        // A browser can deny access before consuming any of the promised blobs.
        result.catch(() => {})
        entries[type] = result
      }
      if (Object.keys(entries).length) return system.write([new ClipboardItem(entries)])
    }
    if (system?.writeText && data.has('text/plain')) {
      const text = await data.get('text/plain')
      if (typeof text === 'string') return system.writeText(text)
    }
    throw new Error('No writable clipboard format')
  }

  attach(parent?: AbortSignal): void {
    if (this.lifetime || parent?.aborted) return
    const { root, options } = this
    const source = options.textInput
    const field = source && 'element' in source ? source.element : source
    const targets = new Set<EventTarget>([root])
    if (field) targets.add(field)
    for (const target of targets) {
      if (owners.has(target)) throw new Error('Clipboard target already attached')
    }
    const lifetime = this.lifetime = new AbortController()
    const { signal } = lifetime
    let composing = false
    const handle = (event: Event) => {
      const e = event as ClipboardEvent
      if (e.defaultPrevented || !e.cancelable || !e.clipboardData) return
      // The innermost editor owns the event even when it leaves the action native.
      if (e.composedPath().find(node => owners.has(node)) !== e.currentTarget) return
      const focus = keyboardFocus(e, field)
      if (focus === 'field' || focus === 'control') return
      if (focus === 'text' && (source && 'element' in source ? source.isComposing : composing)) return
      const handled = e.type === 'paste'
        ? options.paste?.(DomClipboard.fromTransfer(e.clipboardData), focus, e)
        : (e.type === 'copy' ? options.copy : options.cut)?.(e.clipboardData, focus, e)
      if (handled === true) e.preventDefault()
    }
    for (const target of targets) {
      owners.add(target)
      for (const type of ['copy', 'cut', 'paste'] as const) {
        if (options[type]) target.addEventListener(type, handle, { signal })
      }
    }
    if (field && field === source) {
      field.addEventListener('compositionstart', () => { composing = true }, { signal })
      field.addEventListener('compositionend', () => { composing = false }, { signal })
      field.addEventListener('blur', () => { composing = false }, { signal })
    }
    signal.addEventListener('abort', () => {
      for (const target of targets) owners.delete(target)
    }, { once: true })
    parent?.addEventListener('abort', () => this.destroy(), { signal, once: true })
  }

  destroy(): void {
    this.lifetime?.abort()
    this.lifetime = undefined
  }
}
