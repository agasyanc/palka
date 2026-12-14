import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Point } from 'palka/geometry'
import { History, Transaction } from 'palka/history'
import { Scene, SceneNode } from 'palka/scene'
import { Card, CardHitTester } from '../examples/layers/card.js'
import { mountEditor } from '../examples/layers/editor.js'

test('the editor loads without a DOM and a moved card remains pickable after undo', () => {
  assert.equal(typeof mountEditor, 'function')
  const scene = new Scene(new SceneNode('root'))
  const card = new Card('card', 10, 10, 'black')
  scene.add(card)
  scene.hitTesters.register(Card, new CardHitTester())
  const hit = () => {
    scene.root.updateWorldMatrix()
    return scene.hitTesters.resolve(card).test(new Point(20, 20), card)
  }
  const history = new History()
  const tx = new Transaction()
  tx.begin([card])
  card.translate(new Point(40, 0))
  tx.commit(history)
  assert.equal(hit(), null)
  history.undo()
  assert.equal(hit(), card)
  history.redo()
  assert.equal(hit(), null)
  scene.dispose()
})

async function checkImports(page, script) {
  const entry = new URL(page, import.meta.url)
  const html = await readFile(entry, 'utf8')
  const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1])
  const visited = new Set()
  async function visit(url) {
    if (visited.has(url.href)) return
    visited.add(url.href)
    const source = await readFile(url, 'utf8')
    for (const [, name] of source.matchAll(/from ['"]([^'"]+)['"]/g)) {
      if (name.startsWith('palka/')) assert.ok(imports[name], name)
      await visit(imports[name] ? new URL(imports[name], entry) : new URL(name, url))
    }
  }
  await visit(new URL(script, entry))
}

test('the layers editor maps all transitive imports', () =>
  checkImports('../examples/layers/index.html', './editor.js'))

test('the gallery maps all transitive imports', () =>
  checkImports('../index.html', './examples/gallery.js'))

test('the board example converges after duplicate delivery and reload', async () => {
  await import('../examples/board.mjs')
})
