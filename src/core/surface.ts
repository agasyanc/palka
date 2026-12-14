export interface SurfaceMetrics {
  /** Local CSS dimensions, independent of the integer backing buffer. */
  width: number
  height: number
  pixelWidth: number
  pixelHeight: number
  pixelRatioX: number
  pixelRatioY: number
}

export function surfaceMetrics(width: number, height: number, ratio = 1): SurfaceMetrics {
  if (![width, height, ratio].every(Number.isFinite) || width < 0 || height < 0 || ratio <= 0) {
    throw new RangeError('Expected non-negative dimensions and a positive pixel ratio')
  }
  const pixelWidth = width ? Math.max(1, Math.round(width * ratio)) : 0
  const pixelHeight = height ? Math.max(1, Math.round(height * ratio)) : 0
  return {
    width, height, pixelWidth, pixelHeight,
    pixelRatioX: width ? pixelWidth / width : ratio,
    pixelRatioY: height ? pixelHeight / height : ratio
  }
}

/** Observe the layout host, including monitor changes that leave CSS size unchanged. */
export function observeSurface(host: Element, resize: (size: SurfaceMetrics) => void): () => void {
  const view = host.ownerDocument.defaultView
  if (!view) throw new Error('Expected a surface with a window')
  let previous: SurfaceMetrics | undefined
  let resolution: MediaQueryList
  const measure = () => {
    const { width, height } = host.getBoundingClientRect()
    const size = surfaceMetrics(width, height, view.devicePixelRatio || 1)
    if (previous && previous.width === width && previous.height === height &&
        previous.pixelWidth === size.pixelWidth && previous.pixelHeight === size.pixelHeight) return
    previous = size
    resize(size)
  }
  const watchResolution = () => {
    resolution = view.matchMedia('(resolution: ' + view.devicePixelRatio + 'dppx)')
    resolution.addEventListener('change', changed, { once: true })
  }
  const changed = () => {
    watchResolution()
    measure()
  }
  const observer = new view.ResizeObserver(measure)
  observer.observe(host)
  watchResolution()
  const frame = view.requestAnimationFrame(measure)
  return () => {
    observer.disconnect()
    view.cancelAnimationFrame(frame)
    resolution.removeEventListener('change', changed)
  }
}
