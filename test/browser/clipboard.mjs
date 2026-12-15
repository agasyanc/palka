import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

let browser
before(async () => { browser = await chromium.launch({ channel: 'chrome' }) })
after(async () => { await browser?.close() })

async function editor(t) {
  const page = await browser.newPage()
  t.after(() => page.close())
  await page.route('https://palka.test/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: `
      <!doctype html><script type="importmap">{"imports":{"palka/":"/dist/"}}</script>
      <main tabindex="0"><canvas tabindex="0"></canvas><input><textarea></textarea>
      <div contenteditable>native</div><button>OK</button><div id="shadow"></div></main>
      <svg tabindex="0"></svg><aside></aside>
    ` })
    return route.fulfill({ path: '.' + path + '.js', contentType: 'text/javascript' })
  })
  await page.goto('https://palka.test/')
  await page.evaluate(async () => {
    // Keep Chrome's real ClipboardItem, File and DataTransfer, but never access the OS clipboard.
    Object.defineProperty(navigator, 'clipboard', { value: {}, configurable: true })
    const { DomClipboard } = await import('palka/dom-clipboard')
    const { ClipboardData } = await import('palka/clipboard')
    const { TextInput } = await import('palka/text-input')
    Object.assign(window, { DomClipboard, ClipboardData, TextInput })
    window.send = (target, type = 'paste', transfer = new DataTransfer()) => {
      target.focus()
      const event = new ClipboardEvent(type, { clipboardData: transfer, cancelable: true, bubbles: true, composed: true })
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
  })
  return page
}

test('one focused editor handles a gesture, including nested surfaces and native fields', async t => {
  const page = await editor(t)
  const result = await page.evaluate(() => {
    const calls = []
    const root = document.querySelector('main')
    const canvas = root.querySelector('canvas')
    const svg = document.querySelector('svg')
    const input = document.createElement('input')
    root.querySelector('#shadow').attachShadow({ mode: 'open' }).append(input)
    const outer = new DomClipboard(root, { paste() { calls.push('outer'); return true } })
    const inner = new DomClipboard(canvas, {
      paste(data, focus) { calls.push(focus); return false },
      copy(out) { out.setData('text/plain', 'board'); return true },
      cut(out) { out.setData('text/plain', 'cut'); return true }
    })
    const other = new DomClipboard(svg, { paste() { calls.push('svg'); return true } })
    outer.attach()
    inner.attach()
    other.attach()
    const canceled = [send(canvas), send(svg), send(root)]
    for (const field of [...root.querySelectorAll('input,textarea,button,[contenteditable]'), input]) {
      canceled.push(send(field))
    }
    const writes = ['copy', 'cut'].map(type => {
      const transfer = new DataTransfer()
      return [send(canvas, type, transfer), transfer.getData('text/plain')]
    })
    root.addEventListener('paste', e => e.preventDefault(), { capture: true, once: true })
    send(canvas)
    return { calls, canceled, writes }
  })
  assert.deepEqual(result.calls, ['surface', 'svg', 'outer'])
  assert.deepEqual(result.canceled, [false, true, true, false, false, false, false, false])
  assert.deepEqual(result.writes, [[true, 'board'], [true, 'cut']])
})

test('TextInput outside the editor stays isolated during IME and releases on abort', async t => {
  const page = await editor(t)
  const result = await page.evaluate(() => {
    const calls = []
    const input = new TextInput({ onText: value => calls.push(value) })
    input.attach(document.querySelector('aside'))
    const root = document.querySelector('main')
    const bridge = new DomClipboard(root, {
      textInput: input,
      paste(data, focus) { calls.push(focus); return true }
    })
    const owner = new AbortController()
    bridge.attach(owner.signal)
    bridge.attach()
    input.focus()
    const field = input.element
    const canceled = [send(field)]
    field.dispatchEvent(new CompositionEvent('compositionstart'))
    canceled.push(send(field))
    field.dispatchEvent(new CompositionEvent('compositionend', { data: '字' }))
    canceled.push(send(field))
    owner.abort()
    bridge.attach(owner.signal)
    canceled.push(send(field), send(root))
    bridge.attach()
    canceled.push(send(root))
    bridge.destroy()
    bridge.destroy()
    canceled.push(send(field))
    input.destroy()
    return { calls, canceled }
  })
  assert.deepEqual(result.calls, ['text', '字', 'text', 'surface'])
  assert.deepEqual(result.canceled, [true, false, true, false, false, true, false])
})

test('raw textarea nested inside the editor receives one callback and native composition', async t => {
  const page = await editor(t)
  assert.deepEqual(await page.evaluate(() => {
    const root = document.querySelector('main')
    const field = root.querySelector('textarea')
    const calls = []
    const host = new DomClipboard(root, { textInput: field, paste(_, focus) { calls.push(focus); return false } })
    host.attach()
    send(field)
    field.dispatchEvent(new CompositionEvent('compositionstart'))
    send(field)
    root.focus()
    send(field)
    return calls
  }), ['text', 'text'])
})

test('paste snapshots event strings and retains file bytes after the transfer is cleared', async t => {
  const page = await editor(t)
  const values = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')
    let packet
    new DomClipboard(canvas, { paste(data) { packet = data; return true } }).attach()
    const transfer = new DataTransfer()
    transfer.setData('text/plain', ' A ')
    transfer.setData('image/svg+xml', '<svg/>')
    transfer.items.add(new File([new Uint8Array([5, 6])], 'img.png', { type: 'image/png' }))
    send(canvas, 'paste', transfer)
    transfer.items.clear()
    return [packet instanceof ClipboardData, await packet.get('text/plain'), await packet.get('image/svg+xml'),
      Array.from(new Uint8Array(await packet.get('image/png'))), packet.has('files')]
  })
  assert.deepEqual(values, [true, ' A ', '<svg/>', [5, 6], false])
})

test('system write starts immediately with one multi-format item and read materializes on demand', async t => {
  const page = await editor(t)
  const result = await page.evaluate(async () => {
    let written, generated = 0, skipped = 0, loaded = 0
    navigator.clipboard.write = async items => { written = items }
    const pending = DomClipboard.write(new ClipboardData()
      .set('application/vnd.example.label+json', () => { skipped++; return '{}' })
      .set('text/plain', 'hello')
      .set('image/png', async () => { generated++; return new Uint8Array([4, 2]) }))
    const immediate = written?.length === 1 && generated === 0
    await pending
    const item = written[0]
    navigator.clipboard.read = async () => [{
      types: item.types,
      getType(type) { loaded++; return item.getType(type) }
    }, { types: ['text/html'] }]
    const data = await DomClipboard.read()
    const initial = loaded
    const bytes = await data.get('image/png')
    await data.get('image/png')
    return { immediate, initial, skipped, generated, loaded, bytes: Array.from(new Uint8Array(bytes)),
      text: await data.get('text/plain'), mixed: data.has('text/html') }
  })
  assert.deepEqual(result, { immediate: true, initial: 0, skipped: 0, generated: 1, loaded: 1,
    bytes: [4, 2], text: 'hello', mixed: false })
})

test('text-only clipboard preserves empty strings and permission denial never triggers a retry', async t => {
  const page = await editor(t)
  const values = await page.evaluate(async () => {
    const log = []
    const system = navigator.clipboard
    const packet = new ClipboardData().set('text/plain', '')
    system.writeText = async value => log.push(value)
    system.readText = async () => ''
    await DomClipboard.write(packet)
    log.push(await (await DomClipboard.read()).get('text/plain'))
    system.read = system.write = async () => { throw new DOMException('Denied', 'NotAllowedError') }
    for (const run of [() => DomClipboard.write(packet), () => DomClipboard.read()]) {
      try { await run() } catch (e) { log.push(e.name) }
    }
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    for (const run of [() => DomClipboard.write(packet), () => DomClipboard.read()]) {
      try { await run() } catch (e) { log.push(e.message) }
    }
    return log
  })
  assert.deepEqual(values, ['', '', 'NotAllowedError', 'NotAllowedError',
    'No writable clipboard format', 'Clipboard reading is unavailable'])
})

test('a failed or missing representation cannot report a successful write', async t => {
  const page = await editor(t)
  const result = await page.evaluate(async () => {
    const errors = []
    let writes = 0
    navigator.clipboard.write = async ([item]) => {
      for (const type of item.types) await item.getType(type)
      writes++
    }
    for (const packet of [
      new ClipboardData().set('image/png', () => { throw Error('encoder failed') }),
      new ClipboardData().set('text/plain', () => null),
      new ClipboardData()
    ]) {
      try { await DomClipboard.write(packet) } catch { errors.push(true) }
    }
    return { writes, errors }
  })
  assert.deepEqual(result, { writes: 0, errors: [true, true, true] })
})

test('exclusive textarea ownership survives failed attachment and can transfer on destroy', async t => {
  const page = await editor(t)
  const result = await page.evaluate(() => {
    const root = document.querySelector('canvas')
    const field = document.querySelector('textarea')
    const calls = []
    const first = new DomClipboard(root, { textInput: field, copy() { calls.push(1); return true } })
    const second = new DomClipboard(document.querySelector('svg'), {
      textInput: field, copy() { calls.push(2); return true }
    })
    first.attach()
    try { second.attach() } catch { calls.push('busy') }
    send(field, 'copy')
    first.destroy()
    second.attach()
    send(field, 'copy')
    send(root, 'copy')
    return calls
  })
  assert.deepEqual(result, ['busy', 1, 2])
})
