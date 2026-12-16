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
    'examples/vertex-edit.js', 'examples/studio/nodes.js', 'examples/studio/transform.js',
    'examples/studio/editor.js', 'examples/studio/model.js', 'examples/studio/pen.js', 'docs/studio.md',
    'examples/paths.js', 'examples/layers/index.html', 'examples/board.mjs', 'examples/motion.js']) {
    const contents = readFileSync(join(root, file))
    if (name === pkg.name || !/\.(?:html|m?js)$/.test(file)) assert.deepEqual(contents, readFileSync(file), file)
    else assert.ok(contents.length, file)
  }

  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import {studioModel} from './node_modules/${name}/examples/studio/model.js'
    const { scene, selection, remove, history } = studioModel()
    const first = scene.root.children[0]
    selection.select(first)
    remove()
    history.undo()
    if (!first || scene.root.children[0] !== first) throw Error('Studio undo')
  `], { cwd: dir, stdio: 'inherit' })
  execFileSync(process.execPath, [join(root, 'examples/board.mjs')], { cwd: dir, stdio: 'inherit' })
  assert.deepEqual(readFileSync(join(root, 'dist/ui.css')), readFileSync('src/core/ui.css'))
  // The standalone clipboard entry must be usable without TypeScript's DOM library.
  writeFileSync(join(dir, 'clipboard.ts'), `
    import { Scene, SceneNode, HitTester } from '${name}/scene'
    {
      type Query = { x: number }
      type Hit = SceneNode | { kind: 'curve', node: SceneNode, t: number }
      const root = new SceneNode('root')
      const simple = new Scene<SceneNode, SceneNode, Query>(root)
      const rich = new Scene<SceneNode, SceneNode, Query, Hit>(root)
      const legacy: HitTester<Query, SceneNode> = { test: (_, node) => node }
      const curve: HitTester<Query, SceneNode, Hit> = { test: (_, node) => ({ kind: 'curve', node, t: 0 }) }
      simple.hitTesters.register(SceneNode, legacy)
      rich.hitTesters.registerDefault(SceneNode, legacy)
      rich.hitTesters.register(SceneNode, curve)
      const old: SceneNode | null = simple.findChild(root, n => simple.hitTesters.resolve(n)?.test({x:0}, n) ?? null)
      const hit = rich.findChild(root, n => rich.hitTesters.resolve(n)?.test({x:0}, n) ?? null)
      if (hit && !(hit instanceof SceneNode)) { const t: number = hit.t }
      const frame: number | null = simple.findChild(root, () => 0)
      // @ts-expect-error a node-only registry does not accept structured hits
      simple.hitTesters.register(SceneNode, curve)
      // @ts-expect-error this editor's hits do not include strings
      rich.hitTesters.register(SceneNode, { test: () => 'curve' })
    }
    import { Properties, PropertyBinding, ValueType } from '${name}/properties'
    const pictures = new Properties<{ opacity: number }>()
    const number = new ValueType<number>('number')
    const opacity = pictures.define('opacity', number, picture => picture.opacity)
    import { type Source, Curve, Expression, PropertyAddress, PropertyChannel, Track, Interpolator, EvaluationContext } from '${name}/animation'
    const numeric = pictures.define('numeric', ValueType.number, p => p.opacity)
    const scalar: number = ValueType.number.mix(0, 10, .25)
    const automatic = new Track(new PropertyAddress('picture', numeric), [{time:0,value:0}, {time:1,value:10}])
    if (automatic.sample(.25) !== scalar) throw Error('Default numeric interpolation')
    const legacyMixer = new Interpolator<number>((a,b,t) => a+(b-a)*t, () => null)
    const quadratic = new Interpolator<number>({
      mix: (a,b,t) => a+(b-a)*t*t,
      derivative: (a,b,t) => 2*t*(b-a)
    })
    if (automatic.interpolator.derivative?.(0,10,.5) !== 10 || legacyMixer.derivative ||
      quadratic.derivative?.(0,10,.25) !== 5) throw Error('Mixer derivatives')
    // @ts-expect-error a numeric mixer cannot return text for its derivative
    if (false) new Interpolator<number>({mix:legacyMixer.mix, derivative:()=> 'bad'})
    const timed = new Track(automatic.address, [
      {time:0,value:0,curve: t => t * t},
      {time:1,value:8,curve: Curve.bezier(.42,0,.58,1)},
      {time:2,value:12}
    ])
    const midpoint: number = timed.keys[0].curve!.evaluate(.5)
    if (timed.sample(.5) !== 2 || midpoint !== .25 || timed.sample(1.5) !== 10) throw Error('Curve')
    // @ts-expect-error a progress function must return a number
    if (false) new Track(automatic.address, [{time:0,value:1,curve:t => String(t)}])
    const legacy = new ValueType<number>('legacy', (a, b) => a === b)
    const customType = new ValueType<number>('custom', {equals: legacy.equals, mix: (a,b,t) => a+(b-a)*t*t})
    const flag: ValueType<boolean> = ValueType.boolean
    const label: ValueType<string> = ValueType.string
    // @ts-expect-error a numeric mix must return a number
    if (false) new ValueType<number>('bad', { mix: (a,b,t) => String(t) })
    // @ts-expect-error numeric keys cannot contain text
    if (false) new Track(automatic.address, [{time:0, value:'bad'}])
    import { numberConstraint } from '${name}/number'
    const unit = numberConstraint({min: 0, max: 1})
    const limited = pictures.define('limited', ValueType.number, p => p.opacity, {
      normalize: (value, picture) => unit(value * picture.opacity)
    })
    const constrained = new PropertyAddress('limited', limited)
    const staticFrame = new EvaluationContext(0)
    if (staticFrame.read(constrained, {opacity:2}) !== 1) throw Error('Property normalization')
    // @ts-expect-error a numeric normalizer must return a number
    if (false) pictures.define('bad', ValueType.number, p => p.opacity, { normalize: v => String(v) })
    // @ts-expect-error a numeric channel must return a number
    if (false) new PropertyChannel('bad', ValueType.number, (p: {x:number}) => p.x, { normalize: () => false })
    const address = new PropertyAddress('photo', opacity)
    const fade = new Track(address, [{time: 0, value: 0}, {time: 1, value: 1}], Interpolator.linear)
    const frame = new EvaluationContext(0.5, [fade])
    type Picture = { opacity: number }
    type Env = { gain: number }
    const gainAddress = new PropertyAddress('gain', opacity)
    const custom: Source<Picture, number, Env> = {
      address: gainAddress,
      sample: (time, ctx) => time * ctx.environment.gain
    }
    const plain: Source<Picture, number> = fade
    const mixed = new EvaluationContext(1, [custom, plain], { environment: { gain: 2 } })
    const gain: number = mixed.at(2).environment.gain
    if (gain !== 2 || mixed.read(gainAddress, {opacity:0}) !== 2) throw Error('Source environment')
    const boost = new Expression<Picture, number, Env>(address, (value, ctx) => value * ctx.environment.gain)
    const offset = new Expression(gainAddress, (value, ctx) => value + ctx.base(address, {opacity:0}))
    const projected = new EvaluationContext(.5, [fade], { expressions: [boost, offset], environment: { gain: 2 } })
    const before: number = projected.base(address, {opacity:0})
    if (before !== .5 || projected.read(address, {opacity:0}) !== 1) throw Error('Expression')
    new EvaluationContext(0, [], { expressions: [offset] })
    // @ts-expect-error a numeric expression cannot return text
    if (false) new Expression(address, value => String(value))
    // @ts-expect-error gain is required even if there are no tracks
    if (false) new EvaluationContext(0, [], { expressions: [boost] })
    // @ts-expect-error base uses the same target type as read
    if (false) projected.base(address, {visible:true})
    const inferred = new EvaluationContext(1, [fade], { environment: { fps: 24 } })
    const fps: number = inferred.at(2).environment.fps
    // @ts-expect-error a source requiring gain cannot run with no environment
    if (false) new EvaluationContext(1, [custom])
    // @ts-expect-error gain must be numeric
    if (false) new EvaluationContext(1, [custom], { environment: { gain: 'bad' } })
    // @ts-expect-error result must match the property
    const invalid: Source<Picture, number> = { address, sample: () => 'bad' }
    // @ts-expect-error unknown environment key
    if (false) mixed.at(2).environment.fps
    import { KeyframeEditor } from '${name}/keyframes'
    import { History as KeyHistory } from '${name}/history'
    import { InteractionController as KeyController } from '${name}/interaction'
    const keyHistory = new KeyHistory()
    const editor = new KeyframeEditor(keyHistory, [fade])
    const insertHistory = new KeyHistory()
    const insertEditor = new KeyframeEditor(insertHistory, [timed])
    insertEditor.seek(1.25)
    const added: boolean = insertEditor.insertKey(timed.address)
    const sliced = timed.insertKey(1.25)
    if (!added || !sliced.keys[1].curve?.controls ||
        Math.abs(sliced.sample(1.7) - timed.sample(1.7)) > 1e-9) throw Error('Shape-preserving insertion')
    // @ts-expect-error insertKey needs a numeric time
    if (false) timed.insertKey('1')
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
    const preview = editor.frame({ expressions: [boost], environment: { gain: 3 } })
    const inputGain: number = preview.environment.gain
    if (preview.read(address, photo) !== 1.5 || preview.base(address, photo) !== .5) throw Error('Preview')
    editor.frame({ expressions: [offset] })
    // @ts-expect-error a frame using boost needs its environment
    if (false) editor.frame({ expressions: [boost] })
    // @ts-expect-error invalid environment for boost
    if (false) editor.frame({ expressions: [boost], environment: { gain: '3' } })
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
    import { Point } from '${name}/geometry'
    import { ArcLengthTable, cubicTangent, type BezierHandles, autoHandles, moveHandle } from '${name}/bezier'
    import { Motion, CubicMotion, velocityAt, type VelocityOptions } from '${name}/motion'
    import { Property, ValueType } from '${name}/properties'
    import { Curve, PropertyAddress, Track } from '${name}/animation'
    const from = new Point(), to = new Point(100, 0)
    const pair: BezierHandles = autoHandles(from, new Point(50,0), to, {tension: .5})
    const aligned = moveHandle(pair, 'outgoing', new Point(0,20), 'aligned')
    if (Math.abs(aligned.incoming.y + 50/6) > 1e-9) throw Error('Aligned handles')
    // @ts-expect-error auto is a construction rule, not a manual handle mode
    if (false) moveHandle(pair, 'incoming', from, 'auto')
    // @ts-expect-error handles have an incoming and outgoing side only
    if (false) moveHandle(pair, 'center', to)
    const path: CubicMotion = Motion.cubic(new Point(0,100), new Point(0,100))
    const heading: Point | null = cubicTangent(path.segment(from, to), 0)
    const tangent: Point | null = path.tangent(from, to, .5)
    const delta: Point | null = path.derivative(from, to, .5)
    const rate: number | null = new Curve(t => t*t, t => 2*t).derivative(.5)
    if (heading?.y !== 1 || tangent?.x !== 1 || delta?.x !== 200 || rate !== 1) throw Error('Motion derivatives')
    // @ts-expect-error a custom derivative must return a number
    if (false) new Curve(t => t, () => 'fast')
    const parts: readonly [CubicMotion, CubicMotion] | null = path.split(from, to, .5)
    if (!parts || parts[0].outgoing.y !== 50) throw Error('Spatial split')
    const table: ArcLengthTable = path.table(from, to)
    const position = new Property('position', new ValueType<Point>('point'), (node: {pos:Point}) => node.pos)
    const motion = new Track(new PropertyAddress('node', position), [
      {time:0, value:from, curve:Curve.easeInOut, interpolator:path}, {time:2, value:to}
    ])
    import { editSpatialHandle, editTemporalHandle } from '${name}/animation-handles'
    import { KeyframeEditor } from '${name}/keyframes'
    import { History as KeyHistory } from '${name}/history'
    import { InteractionController as KeyController } from '${name}/interaction'
    const alpha = new Property('alpha', ValueType.number, (node: {alpha:number}) => node.alpha)
    const fade = new Track(new PropertyAddress('node', alpha), [{time:0,value:0},{time:1,value:1}])
    const sampling: VelocityOptions = {step:.001, side:'incoming'}
    const measured: Point | null = velocityAt(motion, 1, sampling)
    if (!measured || measured.x < 170 || measured.x > 175) throw Error('Track velocity')
    if (!velocityAt(t => ({x:t, y:t}), 0, {step:.01})) throw Error('Callback velocity')
    // @ts-expect-error a numeric track does not supply a 2D position
    if (false) velocityAt(fade, 1, sampling)
    // @ts-expect-error choose a step in the same units as time
    if (false) velocityAt(motion, 1, {})
    for (const method of ['auto','analytic','numeric'] as const) {
      if (!velocityAt(motion, 1, { ...sampling, method })) throw Error('Velocity mode')
    }
    // @ts-expect-error unsupported method
    if (false) velocityAt(motion, 1, {step:.01,method:'both'})
    const handleEditor = new KeyframeEditor(new KeyHistory(), [motion, fade])
    const drag = new KeyController<Point>()
    const spatial = editSpatialHandle(handleEditor, motion.address, 0, 'outgoing')
    const temporal = editTemporalHandle(handleEditor, fade.address, 0, 'outgoing')
    if (!spatial || !temporal) throw Error('Expected handle interactions')
    drag.begin(spatial)
    drag.update(new Point(10, 50))
    if (handleEditor.previewTrack(motion.address) === motion) throw Error('Missing motion preview')
    drag.cancel()
    drag.begin(temporal)
    drag.update(new Point(.2, .5))
    drag.commit()
    // @ts-expect-error a scalar track has no spatial handles
    if (false) editSpatialHandle(handleEditor, fade.address, 0, 'incoming')
    if (Math.abs(table.length-200)>1e-6 || motion.insertKey(.5).sample(1).distance(new Point(50,75))>1e-6) {
      throw Error('Distance sampling')
    }
    // @ts-expect-error unknown parameterization
    if (false) Motion.cubic(from, to, {parameterization:'time'})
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
