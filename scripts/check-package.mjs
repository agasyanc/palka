// Exercise the actual packed files outside the repository and its node_modules.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const name = process.argv[3] ?? pkg.name
const dir = mkdtempSync(join(tmpdir(), 'palka-consumer-'))
const npm = (args, cwd) => execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
  cwd, encoding: 'utf8'
})

try {
  // npm test has already built dist. Also accept the exact archive for a release.
  const archive = process.argv[2] ? resolve(process.argv[2]) :
    join(dir, npm(['pack', '--silent', '--ignore-scripts', '--pack-destination', dir]).trim())
  writeFileSync(join(dir, 'package.json'), '{"type":"module","private":true}')
  npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', archive], dir)

  const root = join(dir, 'node_modules', name)
  const installed = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(installed.name, name)
  assert.equal(installed.version, pkg.version)
  assert.deepEqual(installed.exports, pkg.exports)
  assert.equal(installed.license, 'MIT')
  for (const file of ['LICENSE', 'README.md', 'index.html', 'examples/gallery.js', 'docs/assets/palka-dark.png', 'docs/assets/palka-light.png',
    'examples/layers/index.html', 'examples/board.mjs']) {
    const contents = readFileSync(join(root, file))
    if (name === pkg.name || !/\.(?:html|m?js)$/.test(file)) assert.deepEqual(contents, readFileSync(file), file)
    else assert.ok(contents.length, file)
  }

  execFileSync(process.execPath, [join(root, 'examples/board.mjs')], { cwd: dir, stdio: 'inherit' })
  assert.deepEqual(readFileSync(join(root, 'dist/ui.css')), readFileSync('src/core/ui.css'))
  // The standalone clipboard entry must be usable without TypeScript's DOM library.
  writeFileSync(join(dir, 'clipboard.ts'), `
    import { Properties, PropertyBinding, ValueType } from '${name}/properties'
    const pictures = new Properties<{ opacity: number }>()
    const number = new ValueType<number>('number')
    const opacity = pictures.define('opacity', number, picture => picture.opacity)
    import { PropertyAddress, PropertyChannel, Track, Interpolator, EvaluationContext } from '${name}/animation'
    const address = new PropertyAddress('photo', opacity)
    const fade = new Track(address, [{time: 0, value: 0}, {time: 1, value: 1}], Interpolator.linear)
    const frame = new EvaluationContext(0.5, [fade])
    import { KeyframeEditor } from '${name}/keyframes'
    import { History as KeyHistory } from '${name}/history'
    import { InteractionController as KeyController } from '${name}/interaction'
    const keyHistory = new KeyHistory()
    const editor = new KeyframeEditor(keyHistory, [fade])
    type Point = { x: number, y: number }
    const coords = new Properties<{ position: Point }>()
    const position = coords.define('position', new ValueType<Point>('point'), p => p.position)
    const whole = new PropertyAddress('card', position)
    const horizontal = new PropertyChannel('x', number, (p: Point) => p.x)
    const onlyX = new Track(horizontal.address(whole), [{time: 0, value: 0}])
    const pos = new EvaluationContext(1, [onlyX])
    const card = {position:{x:1, y:2}}
    const pointResult: Point = pos.compose(whole, card, (base, read) => ({...base, x:read(horizontal)}))
    if (pointResult.x !== 0 || pointResult.y !== 2) throw Error('Channel override')
    // @ts-expect-error a point channel cannot target scalar opacity
    if (false) horizontal.address(address)
    // @ts-expect-error a numeric channel cannot hold a string
    if (false) new Track(horizontal.address(whole), [{time: 0, value: 'bad'}])
    // @ts-expect-error the assembler must return a point
    if (false) pos.compose(whole, card, (_, read) => read(horizontal))
    const move = editor.edit<Point>(add => {
      add(whole, card, (start, delta) => ({x: start.x, y: start.y + delta.y}))
      add(horizontal.address(whole), card, (start, delta) => start + delta.x)
      // @ts-expect-error a channel update must return a number
      if (false) add(horizontal.address(whole), card, (_, delta) => delta)
      // @ts-expect-error a position update must return a point
      if (false) add(whole, card, (_, delta) => delta.x)
      // @ts-expect-error an unrelated target cannot supply the base position
      if (false) add(whole, {opacity:1}, start => start)
    })
    const drag = new KeyController<Point>()
    drag.begin(move!)
    drag.update({x: 4, y: 7})
    drag.commit()
    if (editor.read(whole, card).y !== 9 || editor.read(horizontal.address(whole), card) !== 5) throw Error('Drag')
    keyHistory.undo()
    if (editor.track(whole) || editor.track(horizontal.address(whole))) throw Error('Drag undo')
    const photo = { opacity: 0.3 }
    const field = editor.bind(opacity, () => [photo], {
      address: () => address,
      apply: (initial, change: { delta: number }) => initial + change.delta
    })
    const gesture = new KeyController<{ delta: number }>()
    gesture.begin(field.createEdit()!)
    gesture.update({ delta: 0.5 })
    gesture.commit()
    if (editor.read(address, photo) !== 0.5 || photo.opacity !== 0.3) throw Error('Key edit')
    keyHistory.undo()
    if (editor.read(address, photo) !== 0) throw Error('Key undo')
    new EvaluationContext(1, editor.tracks)
    // @ts-expect-error a key delta must be numeric
    if (false) field.createEdit()?.update({ delta: false })
    const alpha: number = frame.read(address, {opacity: 1})
    if (alpha !== 0.5) throw Error('Invalid sample')
    // @ts-expect-error a numeric track cannot store boolean keys
    if (false) new Track(address, [{time: 0, value: false}])
    // @ts-expect-error the target must match the property
    if (false) frame.read(address, {visible: false})
    const value: number = opacity.get({ opacity: 0 })
    const binding = new PropertyBinding(opacity, () => [{ opacity: 0 }], {
      edit: targets => ({
        update(change: { delta: number }) { targets[0].opacity += change.delta },
        commit() {}, cancel() {}
      })
    })
    const reading = binding.read()
    if (reading.state === 'uniform') reading.value.toFixed()
    binding.createEdit()?.update({ delta: 1 })
    // @ts-expect-error the edit accepts a delta operation
    if (false) binding.createEdit()?.update(1)
    if (value !== 0) throw Error('Invalid opacity')
    // @ts-expect-error a numeric property cannot return a string
    pictures.define('bad', number, () => 'oops')
    // @ts-expect-error an unrelated target cannot be read
    if (false) opacity.get({ visible: true })
    import { Actions, type Action } from '${name}/actions'
    const actions = new Actions()
    const toggle: Action = { id: 'grid', label: 'Grid', run() {} }
    actions.register(toggle)
    if (actions.run('grid') !== true) throw Error('Synchronous action failed')
    import { Clipboard, ClipboardCodec, ClipboardData, type ClipboardValue } from '${name}/clipboard'
    class Label extends ClipboardCodec<string> {
      readonly type = 'text/plain'
      encode(value: string) { return value }
      decode(raw: ClipboardValue) { return typeof raw === 'string' ? raw : null }
    }
    const clipboard = new Clipboard<string>()
    clipboard.register(new Label())
    const copy: ClipboardData = clipboard.copy('label')
    const result = await clipboard.read(copy)
    if (result.status !== 'ok' || result.value !== 'label') throw Error('Clipboard round trip failed')
  `)
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--strict', '--lib', 'ES2022',
    '--target', 'ES2022', '--module', 'NodeNext', 'clipboard.ts'], { cwd: dir, stdio: 'inherit' })
  execFileSync(process.execPath, ['clipboard.js'], { cwd: dir, stdio: 'inherit' })

  const entries = Object.keys(pkg.exports).filter(key => key !== './ui.css').map(key => name + key.slice(1))
  const imports = entries.map((name, i) => `export * as entry${i} from '${name}'`).join('\n')
  writeFileSync(join(dir, 'consumer.ts'), imports + `
    import { EditorSession, type Extension } from '${name}/session'
    const session = new EditorSession({ active: false })
    const activate: Extension<{ active: boolean }> = context => {
      context.active = true
      return () => { context.active = false }
    }
    session.use(activate)
    session.dispose()
    if (session.context.active) throw Error('Extension still active')
  `)
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--strict',
    '--target', 'ES2020', '--module', 'NodeNext', 'consumer.ts'], { cwd: dir, stdio: 'inherit' })
  execFileSync(process.execPath, ['consumer.js'], { cwd: dir, stdio: 'inherit' })
  console.log(`Verified ${name}@${pkg.version}: ${entries.length} ESM entries and their declarations`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
