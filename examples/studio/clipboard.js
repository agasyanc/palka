import { Style } from 'palka/appearance'
import { Point } from 'palka/geometry'
import { figures } from './model.js'
import { encodeFigures, decodeFigures } from './serialization.js'
import { supportedSource, inventory, installSource, clipboardImage } from './document.js'

const prefix = 'palka.studio/1:'

function selectedSources(nodes,{sources=[],assets}) {
  const index = new Map(sources.map(source=>[source.id,source]))
  return inventory(nodes,[]).map(({id})=>{
    const source = index.get(id)
    if (source && source.kind !== 'missing') return source
    const entry = assets.get(id)
    return entry?.state === 'ready' ? clipboardImage(id,entry.value) : {id,kind:'missing'}
  })
}

function sameSource(a,b) {
  if (!supportedSource(a) || a.kind !== b.kind) return false
  if (a.kind === 'embedded') return a.mime === b.mime && a.base64 === b.base64
  return a.kind === 'external' && a.url === b.url
}

// Prepare the import without changing the target. Only the history command installs it.
function resources(doc,nodes,records) {
  const ids = new Map()
  const added = []
  const sources = doc.sources ?? []
  const used = new Set(inventory(nodes,[]).map(s=>s.id))
  const incoming = inventory(nodes,records)
  for (const source of incoming) {
    if (!used.has(source.id)) continue
    if (!supportedSource(source)) throw new TypeError('Unsupported clipboard asset')
    const match = sources.find(s=>sameSource(s,source))
    if (match) { ids.set(source.id,match.id); continue }
    const id = crypto.randomUUID()
    ids.set(source.id,id)
    added.push(Object.freeze({...source,id}))
  }
  return {
    ids,
    execute() {
      if (!added.length) return
      doc.sources = Object.freeze([...sources,...added])
      for (const source of added) {
        installSource(doc.assets,source,doc.loadExternal)
        if (source.kind === 'embedded') doc.assets.load(source.id).catch(()=>{}) // Assets retains the error for retry.
      }
    },
    undo() {
      if (!added.length) return
      for (const source of added) doc.assets.remove(source.id)
      doc.sources = sources
    }
  }
}

function importNodes(nodes,ids,distance) {
  const styles = new Map()
  const copies = nodes.map(node=>node.clone())
  for (const node of figures(copies)) {
    const {style} = node.shape
    if (style && styles.has(style)) {
      node.setShape(node.shape.withStyle(styles.get(style)))
      continue
    }
    let appearance = node.appearance
    for (const {id,paint} of appearance) {
      if (paint.asset) appearance = appearance.update(id,{paint:paint.with({asset:ids.get(paint.asset)})})
    }
    if (style) {
      const replacement = new Style(appearance)
      styles.set(style,replacement)
      node.setShape(node.shape.withStyle(replacement))
    } else node.setShape(node.shape.withAppearance(appearance))
  }
  for (const copy of copies) copy.translate(new Point(distance,distance))
  return copies
}

export class StudioClipboard {
  constructor(model,doc) {
    this.model = model
    this.doc = doc
  }
  copyLocal() {
    const nodes = this.model.copy()
    if (nodes?.length) this.local = undefined
    return nodes
  }
  copy() {
    const nodes = this.copyLocal()
    if (!nodes?.length) return null
    const assets = selectedSources(nodes,this.doc)
    this.local = prefix + JSON.stringify({copy:crypto.randomUUID(),...encodeFigures(nodes),assets})
    return this.local
  }
  paste(text) {
    if (this.doc.readOnly || typeof text !== 'string' || !text.startsWith(prefix)) return false
    if (text === this.local) {
      this.model.paste()
      return true
    }
    const file = JSON.parse(text.slice(prefix.length))
    const nodes = decodeFigures(file)
    if (!nodes.length) return false
    const batch = resources(this.doc,nodes,file.assets)
    const offset = this.previous === text ? this.offset + 16 : 16
    this.model.insert(importNodes(nodes,batch.ids,offset),batch)
    this.previous = text
    this.offset = offset
    return true
  }
}
