import Point from './point.js';

export default class Circle {
  constructor(public cx: number, public cy: number, public rx: number, public ry: number) { }

  get center(): Point {
    return new Point(this.cx, this.cy)
  }
}
