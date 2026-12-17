import { PreservedData, UnsupportedRecordError } from 'palka/serialization'
import { Assets } from 'palka/assets'
import { figures } from './model.js'
import { encodeFigures, decodeFigures } from './serialization.js'

// The file owns the original sources. Assets owns disposable runtime pixels.
export function supportedSource({kind,version}) {
  return (version === undefined || version === 1) && ['embedded','external','missing'].includes(kind)
}

function sourceRecord(source) {
  const {id,kind,mime,base64,url} = source
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('Invalid asset ID')
  if (typeof kind !== 'string' || !kind.trim() || (source.version !== undefined &&
      (!Number.isSafeInteger(source.version) || source.version < 1))) throw new TypeError('Invalid asset source')
  if (!supportedSource(source)) return Object.freeze(structuredClone(source))
  if (kind === 'missing') return Object.freeze({id,kind})
  if (kind === 'external' && typeof url === 'string' && url.trim())
    return Object.freeze({id,kind,url})
  if (kind === 'embedded' && typeof mime === 'string' && mime.trim() && typeof base64 === 'string')
    return Object.freeze({id,kind,mime,base64})
  throw new TypeError('Invalid asset source: ' + id)
}

export function inventory(nodes,sources) {
  if (!Array.isArray(sources)) throw new TypeError('Expected asset sources')
  const index = new Map()
  for (const source of sources) {
    const record = sourceRecord(source)
    if (index.has(record.id)) throw new Error('Duplicate asset ID: ' + record.id)
    index.set(record.id,record)
  }
  for (const node of figures(nodes)) {
    for (const {paint} of node.appearance) {
      const id = paint.asset
      if (id && !index.has(id)) index.set(id,sourceRecord({id,kind:'missing'}))
    }
  }
  return [...index.values()]
}

// Clipboard events must populate DataTransfer before returning.
export function clipboardImage(id,image) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth ?? image.width
  canvas.height = image.naturalHeight ?? image.height
  canvas.getContext('2d').drawImage(image,0,0)
  const url = canvas.toDataURL('image/png')
  if (!url.startsWith('data:image/png;base64,')) throw new Error('Image capture failed')
  return {id,kind:'embedded',mime:'image/png',base64:url.slice(url.indexOf(',')+1)}
}

async function snapshot(id,image) {
  const width = image.naturalWidth ?? image.width
  const height = image.naturalHeight ?? image.height
  const canvas = new OffscreenCanvas(width,height)
  canvas.getContext('2d').drawImage(image,0,0)
  const blob = await canvas.convertToBlob({type:'image/png'})
  const base64 = await new Promise((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',')+1))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return {id,kind:'embedded',mime:blob.type,base64}
}

/** Capture ready, runtime-only artwork. Never fetch, re-encode or drop a declared source. */
export async function encodeStudio({nodes,assets,sources=[],preserved}) {
  if (preserved?.readOnly) {
    if (nodes.length || sources.length || assets?.size) throw new Error('Unsupported document version is read-only')
    return preserved.original()
  }
  const graph = encodeFigures(nodes)
  const records = inventory(nodes,sources)
  const pending = records.map(record => {
    const entry = assets?.get(record.id)
    return supportedSource(record) && record.kind === 'missing' && entry?.state === 'ready'
      ? snapshot(record.id,entry.value) : record
  })
  const file = {...graph,assets:await Promise.all(pending)}
  return preserved ? preserved.apply(file) : file
}

function loadSource(source,signal,loadExternal) {
  if (!supportedSource(source)) throw new Error('Unsupported asset: ' + source.kind)
  if (source.kind === 'missing') throw new Error('Missing asset: ' + source.id)
  if (source.kind === 'external') {
    if (!loadExternal) throw new Error('External loading disabled')
    return loadExternal(source,signal)
  }
  if (!['image/png','image/jpeg','image/webp','image/avif'].includes(source.mime))
    throw new Error('Unsupported image type: ' + source.mime)
  const binary = atob(source.base64)
  const bytes = new Uint8Array(binary.length)
  for (let i=0;i<bytes.length;i++) bytes[i] = binary.charCodeAt(i)
  return createImageBitmap(new Blob([bytes],{type:source.mime}))
}

// Keep a whole root opaque if a dependency cannot be interpreted. Its internal
// child order and references must never be reconstructed from a partial tree.
function preservation(file,nodes,sources,issues) {
  const known = {...encodeFigures(nodes),assets:sources}
  const extras = new PreservedData(file,known)
  const hadAssets = file.assets !== undefined
  // An opaque object may still need a style after its last visible user detaches.
  const styles = issues.length ? structuredClone(file.records.filter(r => r.space === 'style')) : []
  return {
    apply(current) {
      const result = extras.apply(current)
      if (!hadAssets && !result.assets.length) delete result.assets
      if (styles.length) {
        const used = new Set(result.records.filter(r => r.space === 'style').map(r => r.id))
        const dropped = styles.filter(r => !used.has(r.id))
        if (dropped.length) result.records = [...result.records,...structuredClone(dropped)]
      }
      return result
    }
  }
}

export function installSource(assets,source,loadExternal) {
  assets.lazy(source.id,signal => loadSource(source,signal,loadExternal),image => image.close?.())
}

/** Opening is synchronous. Only an explicit assets.load(id) can start decoding or I/O. */
export function decodeStudio(file,{loadExternal,strict=false}={}) {
  const version = file.version === undefined ? 1 : file.version
  if (!Number.isSafeInteger(version) || version < 1) throw new TypeError('Invalid document version')
  if (version > 1) {
    const message = 'Unknown Studio document version: ' + version
    if (strict) throw new UnsupportedRecordError(message,'studio',version)
    const original = structuredClone(file)
    const preserved = {readOnly:true,original:()=>structuredClone(original)}
    return {nodes:Object.freeze([]),assets:new Assets(),sources:[],preserved,readOnly:true,issues:[{message,version}]}
  }
  const issues = []
  const nodes = decodeFigures(file,strict ? undefined : (ref,error) => {
    issues.push({id:ref.id,type:error.type,version:error.version,message:error.message})
  })
  const sources = Object.freeze(inventory(nodes,file.assets === undefined ? [] : file.assets))
  for (const source of sources) {
    if (supportedSource(source)) continue
    const {id,kind,version} = source
    const message = 'Unsupported asset: ' + kind
    if (strict) throw new UnsupportedRecordError(message,kind,version)
    issues.push({id,type:kind,version,message})
  }
  const preserved = preservation(file,nodes,sources,issues)
  const assets = new Assets()
  for (const source of sources) installSource(assets,source,loadExternal)
  return {nodes,assets,sources,preserved,readOnly:false,issues,loadExternal}
}
