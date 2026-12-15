import type { Cursor, CursorTheme, CursorImage } from 'palka/input'

function cssCursor(image: CursorImage): string {
  const { url, density = 1, variants = [], hotspot, fallback = 'default' } = image
  const point = hotspot ? ` ${Math.round(hotspot.x)} ${Math.round(hotspot.y)}` : ''
  const source = variants.length || density !== 1
    ? 'image-set(' + [{ url, density }, ...variants].map(item =>
      `url(${JSON.stringify(item.url)}) ${item.density}x`).join(', ') + ')'
    : `url(${JSON.stringify(url)})`
  const css = source + point + ', ' + fallback
  return CSS.supports('cursor', css) ? css : fallback
}

/** Bind a surface only. Child controls may still set their own CSS cursor. */
export class DomCursor {
  static css(value: CursorImage | string): string {
    if (typeof value !== 'string') return cssCursor(value)
    return CSS.supports('cursor', value) ? value : 'default'
  }

  private readonly disconnect: () => void
  private disposed = false

  constructor(element: HTMLElement | SVGElement, cursor: Cursor, { theme }: { theme?: CursorTheme } = {}) {
    const style = element.style
    const initial = style.cursor
    const priority = style.getPropertyPriority('cursor')
    const colors = element.ownerDocument.defaultView?.matchMedia('(forced-colors: active)')
    const apply = () => {
      const name = cursor.current
      const value = colors?.matches ? name : theme?.resolve(name) ?? name
      style.cursor = DomCursor.css(value)
    }
    apply()
    const stop = cursor.watch('change', apply)
    const stopTheme = theme?.watch('change', name => {
      if (name === undefined || name === cursor.current) apply()
    })
    colors?.addEventListener('change', apply)
    this.disconnect = () => {
      stop()
      stopTheme?.()
      colors?.removeEventListener('change', apply)
      style.setProperty('cursor', initial, priority)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.disconnect()
  }
}
