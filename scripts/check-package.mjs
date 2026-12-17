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
    'examples/pipelines.js', 'docs/webgl-pipeline.md', 'docs/webgl.md', 'examples/shader.js', 'examples/shader-renderer.js', 'docs/shader.md',
    'examples/vertex-edit.js', 'examples/studio/nodes.js', 'examples/studio/transform.js',
    'examples/studio/editor.js', 'examples/studio/files.js', 'examples/studio/model.js', 'examples/studio/pen.js', 'docs/studio.md',
    'examples/bitmap-paints.js', 'examples/assets.js', 'docs/assets.md', 'examples/paint.js', 'docs/paint.md', 'examples/paths.js', 'examples/layers/index.html', 'examples/board.mjs', 'examples/board.js', 'examples/studio/serialization.js', 'examples/studio/document.js', 'examples/studio/clipboard.js', 'docs/serialization.md', 'examples/motion.js']) {
    const contents = readFileSync(join(root, file))
    if (name === pkg.name || !/\.(?:html|m?js)$/.test(file)) assert.deepEqual(contents, readFileSync(file), file)
    else assert.ok(contents.length, file)
  }

  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import {PaintModel, previewTrack} from './node_modules/${name}/examples/paint.js'
    const sample = new PaintModel()
    const preview = previewTrack(sample.paint,sample.selected)
    if (preview(2) === sample.paint || preview(4) !== sample.paint) throw Error('Paint preview')
    import {studioModel} from './node_modules/${name}/examples/studio/model.js'
    const { scene, selection, remove, history, group, rotate, ungroup } = studioModel()
    const first = scene.root.children[0]
    selection.select(first)
    remove()
    history.undo()
    if (!first || scene.root.children[0] !== first) throw Error('Studio undo')
    selection.select(scene.root.children.slice(0,2))
    group()
    rotate(Math.PI/2)
    ungroup()
    if (selection.items[0] !== first) throw Error('Studio ungroup')
    history.undo()
    if (selection.items[0].kind !== 'group') throw Error('Studio group restoration')
  `], { cwd: dir, stdio: 'inherit' })
  execFileSync(process.execPath, [join(root, 'examples/board.mjs')], { cwd: dir, stdio: 'inherit' })
  assert.deepEqual(readFileSync(join(root, 'dist/ui.css')), readFileSync('src/core/ui.css'))
  // Check standalone entries without TypeScript's DOM library.
  writeFileSync(join(dir, 'clipboard.ts'), `
    import { Codec, Serializer, EncodeContext, DecodeContext, PreservedData, UnsupportedRecordError, type Reference, type SerializedRecord } from '${name}/serialization'
    {
      class Title { constructor(readonly text: string) {} }
      class TitleCodec extends Codec<Title> {
        readonly type = 'sample.title'
        readonly space = 'title'
        id(title: Title) { return title.text }
        readonly version = 2
        encode(title: Title) { return {text:title.text} }
        decode(data: unknown) {
          if (!data || typeof data !== 'object' || !('text' in data) || typeof data.text !== 'string')
            throw Error('Invalid title')
          return new Title(data.text)
        }
      }
      const io = new Serializer()
      const release = io.register(Title, new TitleCodec())
      io.migrate('sample.title',1,old=>({text:String(old)}))
      const title = io.decode({type:'sample.title',version:1,data:'Title'},Title)
      const write = new EncodeContext(io)
      const ref: Reference = write.ref(title)
      const read = new DecodeContext(io, write.records)
      const copy: Title = read.resolve(ref, Title)
      if (copy !== read.resolve(ref)) throw Error('Reference identity')
      const row: SerializedRecord = io.encode(title)
      const extra = new PreservedData({...row, plugin:true}, row)
      if (extra.empty || !(new UnsupportedRecordError('missing','plugin') instanceof Error))
        throw Error('Preservation')
      if (title.text !== 'Title' || row.version !== 2) throw Error('Serialization')
      release()
    }
    import { Assets, type Asset } from '${name}/assets'
    {
      const assets = new Assets<Uint8Array>()
      assets.lazy('pixels', signal => {
        if (signal.aborted) throw Error('Cancelled')
        return new Uint8Array(4)
      })
      const data = await assets.load('pixels')
      const asset: Asset<Uint8Array> | undefined = assets.get('pixels')
      if (asset?.state !== 'ready' || asset.value !== data) throw Error('Asset loading')
      // @ts-expect-error a store enforces the payload type
      if (false) assets.register('bad', 'string')
      assets.dispose()
    }
    import { ShaderPaint, ImagePaint, PatternPaint, imageFit, SolidPaint, LinearGradient } from '${name}/paint'
    import { Shape } from '${name}/shapes'
    import { Appearance, AppearanceItem, Stroke, Fill, Style } from '${name}/appearance'
    import { Color } from '${name}/color'
    import { History, Transaction } from '${name}/history'
    {
      class Texture extends AppearanceItem {
        readonly kind = 'texture'
        constructor() { super({id:'grain'}); Object.freeze(this) }
      }
      const stroke = new Stroke({id:'edge', paint:new Color('#123'), width:3, dash:[4,2]})
      const original = new Appearance([new Fill({id:'body',paint:'#fff'}), stroke, new Texture()])
      const shader = new ShaderPaint({shader:'ribbons',parameters:{tint:[1,0,1],scale:2}})
      if (stroke.with({paint:shader}).paint !== shader || shader.withParameter('scale',2)!==shader) throw Error('Shader paint')
      const photo = new ImagePaint({asset:'tree',fit:'contain'})
      const tile = new PatternPaint({asset:'tile',width:10,height:20})
      const box = {x:0,y:0,width:40,height:30}
      const size = {width:5,height:10}
      if (!photo.matrix(size,box).equals(imageFit(size,box,'contain')) ||
          tile.matrix(size).a !== 2 || stroke.with({paint:tile}).paint !== tile) throw Error('Asset paint')
      const owner = new Style(original,'shared')
      const linked = new Shape({radius:5},owner)
      const local = linked.detach()
      const edits = new History()
      new Transaction().run(edits, [owner], () => {
        owner.appearance = original.replace(stroke.with({width:8})).move('edge',0)
      })
      if (linked.appearance !== owner.appearance || local.appearance !== original) throw Error('Sharing')
      const first = linked.appearance.items[0]
      if (!(first instanceof Stroke) || !(first.paint instanceof SolidPaint) || !(first.paint.color instanceof Color) || first.width !== 8) throw Error('Stroke')
      if (!edits.undo() || owner.appearance !== original || !edits.redo()) throw Error('Appearance history')
      // @ts-expect-error a patch cannot rename a stroke
      if (false) stroke.with({id:'other'})
      if (!(stroke.paint instanceof SolidPaint)) throw Error('Expected solid paint')
      const ramp = new LinearGradient({start:{x:0,y:0},end:{x:1,y:0},stops:[
        {id:'a',offset:0,color:stroke.paint.color},{id:'b',offset:1,color:'#fff'}
      ]})
      const moved: LinearGradient = ramp.updateStop('b',{offset:.8})
      if (stroke.with({paint:moved}).paint !== moved) throw Error('Gradient')
      // @ts-expect-error immutable color
      if (false) first.paint.color.r = 255
      // @ts-expect-error stop identity is stable
      if (false) ramp.updateStop('b',{id:'other'})
      // @ts-expect-error immutable pattern
      if (false) stroke.dash.push(4)
      // @ts-expect-error immutable ordering
      if (false) original.items.reverse()
    }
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
    import { Assets } from '${name}/assets'
    {
      const assets = new Assets<Blob>()
      assets.lazy('image', async signal => (await fetch('/image.png',{signal})).blob())
      assets.dispose()
    }
    import { WebGLDevice, WebGLSurface, WebGLRenderTarget } from '${name}/webgl'
    import { WebGLPipeline, WebGLRenderContext } from '${name}/webgl-pipeline'
    import { SceneNode } from '${name}/scene'
    import type { RenderView } from '${name}/rendering'
    function prepare(gl: WebGL2RenderingContext, view: RenderView) {
      const device = new WebGLDevice(gl)
      const target: WebGLRenderTarget = device.createTarget(128, 128)
      const surface = new WebGLSurface(device)
      target.bind()
      surface.bind()
      const pipeline = new WebGLPipeline({opacity:()=>0.5})
      pipeline.register(SceneNode,{render:context=>{ context.matrix.toJSON() }})
      pipeline.render(new WebGLRenderContext(device,view,surface.metrics),new SceneNode())
      device.dispose()
    }
    import { CanvasPaint, type CanvasImageAsset } from '${name}/canvas-paint'
    import { SolidPaint, paintTransform } from '${name}/paint'
    {
      const images = new Assets<CanvasImageAsset>()
      const paints = new CanvasPaint({assets:images})
      // @ts-expect-error a blob must be decoded before it can back a CanvasPattern
      if (false) new CanvasPaint({assets:new Assets<Blob>()})
      const release = paints.register(SolidPaint,{create:(_ctx,solid) => solid.color.toRgbaString()})
      release()
      const position = paintTransform({space:'local'}).transformPoint({x:1,y:2})
      if (position.x !== 1 || !paints.supports(new SolidPaint('#fff'))) throw Error('Canvas paint')
    }
    import { RectGeometry, EllipseGeometry, LineGeometry, type ShapeGeometry } from '${name}/shapes'
    import { Path, pathBounds } from '${name}/path'
    const shapes: ShapeGeometry[] = [new RectGeometry(8,4), new EllipseGeometry(8,4), new LineGeometry(-8,4)]
    for (const shape of shapes) {
      const editable: Path = shape.toPath()
      if (!(editable instanceof Path) || pathBounds(editable)?.width !== 8) throw Error('Shape conversion')
    }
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
