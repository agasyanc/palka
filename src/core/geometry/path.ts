/** A consumer of absolute path commands in the source's local coordinates. */
export interface PathSink {
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void
  closePath(): void
}

/** Append geometry synchronously. The caller owns the sink, styling and painting. */
export interface PathSource {
  writeTo(sink: PathSink): void
}
