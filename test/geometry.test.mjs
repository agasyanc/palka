import test from 'node:test'
import assert from 'node:assert/strict'
import { Point, Line, Rectangle, Circle, Matrix } from 'palka/geometry'

test('points accept serialized coordinates and degenerate lines project to their start', () => {
  const start = Point.from(['2', 4])
  assert.deepEqual(start, new Point(2, 4))
  const line = new Line(start, start)
  assert.equal(line.project_t(Point.zero()), 0)
  assert.deepEqual(line.closest_point(Point.zero()), start)
})

test('normalized rectangle edges share the public point and line types', () => {
  const rect = new Rectangle(10, 20, -8, -15)
  assert.deepEqual(rect.a, new Point(2, 5))
  assert.ok(rect.a_b instanceof Line)
  assert.equal(rect.a_b.distance(new Point(4, 8)), 3)
  const move = Matrix.translation(2, 3)
  assert.deepEqual(rect.transform(move), new Rectangle(4, 8, 8, 15))
  assert.deepEqual(move.transformRectangle(rect), rect.transform(move))
})

test('circle preserves independent radii and returns its center as a point', () => {
  const circle = new Circle(1, 2, 3, 4)
  assert.deepEqual(circle.center, new Point(1, 2))
  assert.deepEqual([circle.rx, circle.ry], [3, 4])
})
