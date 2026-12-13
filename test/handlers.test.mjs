import test from 'node:test'
import assert from 'node:assert/strict'
import { Renderer, HitTester } from 'palka/scene'
import { Registry } from 'palka/registry'

test('independent rendering and picking work on an external model without a canvas', () => {
  class Row { start = 2; end = 5 }
  class Label extends Renderer {
    render(prefix, row) { return prefix + row.start }
  }
  class Interval extends HitTester {
    test(offset, row) {
      return offset >= row.start && offset < row.end ? { row, offset } : null
    }
  }
  const row = new Row()
  const renderers = new Registry()
  const testers = new Registry()
  const release = renderers.register(Row, new Label())
  testers.register(Row, new Interval())
  assert.equal(renderers.resolve(row).render('line ', row), 'line 2')
  release()
  assert.deepEqual(testers.resolve(row).test(2, row), { row, offset: 2 })
  assert.equal(testers.resolve(row).test(5, row), null)
})
