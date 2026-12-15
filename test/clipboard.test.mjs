import test from 'node:test'
import assert from 'node:assert/strict'
import { Clipboard, ClipboardCodec, ClipboardData } from 'palka/clipboard'

const text = 'text/plain'
const json = 'application/vnd.example+json'
const png = 'image/png'

class TextCodec extends ClipboardCodec {
  type = text
  encode(value) { return value.title }
  decode(raw) { return typeof raw === 'string' ? { title: raw } : null }
}

class DocumentCodec extends ClipboardCodec {
  type = json
  encode(value) { return JSON.stringify(value) }
  decode(raw) {
    const doc = JSON.parse(raw)
    return typeof doc?.title === 'string' ? doc : null
  }
}

test('one snapshot, multiple formats, no DOM, no work for unused representations', async () => {
  const calls = []
  const clipboard = new Clipboard(value => {
    calls.push('snapshot')
    return structuredClone(value)
  })
  clipboard.register(new DocumentCodec())
  clipboard.register(new TextCodec())
  clipboard.register({ type: png, encode() { calls.push('png'); return new Uint8Array([3]) } })
  const value = { title: 'board', nodes: [{ x: 1 }] }
  const data = clipboard.copy(value)
  value.nodes[0].x++
  assert.deepEqual(data.types, [json, text, png])
  assert.deepEqual(await clipboard.read(), { status: 'ok', type: json, value: { title: 'board', nodes: [{ x: 1 }] } })
  assert.equal(await data.get(text), 'board')
  assert.deepEqual(calls, ['snapshot'])
  assert.deepEqual(await data.get(png), new Uint8Array([3]))
  assert.deepEqual(calls, ['snapshot', 'png'])
})

test('in-memory copies are isolated, encode does not replace the last copy, clear leaves exported data intact', async () => {
  const a = new Clipboard(), b = new Clipboard()
  a.register(new TextCodec())
  b.register(new TextCodec())
  const source = { title: 'first' }
  const data = a.copy(source)
  source.title = 'changed'
  a.encode(source)
  assert.equal((await a.read()).value.title, 'first')
  assert.equal((await b.read()).status, 'unsupported')
  a.clear()
  assert.equal((await a.read()).status, 'unsupported')
  assert.equal((await b.read(data)).value.title, 'first')
})

test('concurrent reads share a promise, replacing a pending format cannot overwrite the new source', async () => {
  let calls = 0, release
  const pending = new Promise(resolve => { release = resolve })
  const data = new ClipboardData().set(' TEXT/PLAIN ', async () => { calls++; return pending })
  assert.ok(data.has(text))
  assert.equal(calls, 0)
  const first = data.get(text)
  assert.equal(data.get('Text/Plain'), first)
  data.set(text, '')
  release('old')
  assert.equal(await first, 'old')
  assert.equal(calls, 1)
  assert.equal(await data.get(text), '')
  assert.equal(await data.get(png), null)
  assert.deepEqual(data.types, [text])
  assert.throws(() => data.set(' ', ''), TypeError)
})

test('explicit order is an allow-list, skips duplicates and stops at the first successful decoder', async () => {
  let reads = 0, decodes = 0
  const clipboard = new Clipboard()
  clipboard.register({ type: json, decode() { decodes++; return null } })
  clipboard.register(new TextCodec())
  const data = new ClipboardData().set(text, '').set(json, () => { reads++; return '{}' })
  assert.equal((await clipboard.read(data, { formats: [] })).status, 'unsupported')
  assert.deepEqual(await clipboard.read(data, { formats: [text, json] }), { status: 'ok', type: text, value: { title: '' } })
  assert.equal(reads, 0)
  assert.equal((await clipboard.read(data, { formats: [json, json, text] })).type, text)
  assert.equal(decodes, 1)
  assert.equal((await clipboard.read(data, { formats: [json] })).status, 'invalid')
  assert.equal(reads, 1)
})

test('encode-only and decode-only plugins exchange bytes with per-operation context', async () => {
  const producer = new Clipboard(), consumer = new Clipboard()
  producer.register({ type: png, async encode(n, scale) { return new Uint8Array([n * scale]).buffer } })
  consumer.register({ type: png, async decode(bytes, offset) { return new Uint8Array(bytes)[0] + offset } })
  const data = producer.encode(4, 3)
  assert.equal((await producer.read(data)).status, 'unsupported')
  assert.deepEqual(consumer.encode(4).types, [])
  assert.deepEqual(await consumer.read(data, { context: 2 }), { status: 'ok', type: png, value: 14 })
})

test('unregistering a replaced codec is safe and existing lazy copies keep the original codec', async () => {
  const clipboard = new Clipboard()
  const codec = new TextCodec()
  const stop = clipboard.register(codec)
  const copy = clipboard.copy({ title: 'old' })
  const remove = clipboard.register({ type: text, encode: () => 'new' })
  stop()
  assert.equal(await copy.get(text), 'old')
  assert.equal(await clipboard.encode({}).get(text), 'new')
  remove()
  remove()
  assert.deepEqual(clipboard.encode({}).types, [])
  assert.throws(() => clipboard.register({ type: text }), TypeError)
})

test('a plugin registered during async decoding only applies to subsequent reads', async () => {
  const clipboard = new Clipboard()
  clipboard.register({ type: json, async decode() {
    clipboard.register({ type: text, decode: () => 'new' })
    return null
  } })
  clipboard.register({ type: text, decode: () => 'old' })
  const data = new ClipboardData().set(json, '{}').set(text, 'value')
  assert.equal((await clipboard.read(data)).value, 'old')
  assert.equal((await clipboard.read(data)).value, 'new')
})

test('foreign, empty and corrupt input never revive a previous copy', async () => {
  const clipboard = new Clipboard()
  clipboard.register(new DocumentCodec())
  clipboard.register(new TextCodec())
  clipboard.copy({ title: 'old' })
  assert.equal((await clipboard.read(new ClipboardData())).status, 'unsupported')
  assert.equal((await clipboard.read(new ClipboardData().set('text/html', 'hello'))).status, 'unsupported')
  const broken = new ClipboardData().set(json, '{').set(text, 'other')
  const result = await clipboard.read(broken)
  assert.equal(result.status, 'invalid')
  assert.ok(result.error instanceof SyntaxError)
  assert.equal((await clipboard.read(broken, { formats: [text] })).value.title, 'other')
  assert.equal((await clipboard.read()).value.title, 'old')
})

test('a declined producer can fall through, a failed producer reports unavailable and runs once', async () => {
  const clipboard = new Clipboard()
  clipboard.register(new DocumentCodec())
  clipboard.register(new TextCodec())
  let attempts = 0
  const error = new Error('offline')
  const data = new ClipboardData().set(json, () => null).set(text, 'fallback')
  assert.equal((await clipboard.read(data)).type, text)
  for (const fail of [() => { throw error }, () => Promise.reject(error)]) {
    data.set(json, () => { attempts++; return fail() })
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await clipboard.read(data), { status: 'unavailable', type: json, error })
    }
  }
  assert.equal(attempts, 2)
})

test('synchronous text inspection preserves spaces and empty text without starting lazy formats', () => {
  const data = new ClipboardData().set(text, ' A ').set(json, () => assert.fail('lazy'))
  assert.equal(data.getText(), ' A ')
  assert.equal(data.getText(json), undefined)
  assert.equal(data.set(text, '').getText(), '')
})
