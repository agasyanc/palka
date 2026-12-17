import { decodeStudio, encodeStudio } from './document.js'

function download(file) {
  const blob = new Blob([JSON.stringify(file)],{type:'application/json'})
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = 'studio.palka.json'
    link.click()
  } finally {
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
}

export function studioFiles(panel,doc,model,{replace,pending}) {
  const picker = panel.querySelector('input[type=file]')
  const save = panel.querySelector('[data-file=save]')
  const open = panel.querySelector('[data-file=open]')
  const notice = panel.querySelector('[data-file-message]')
  const {scene,history} = model
  let disposed = false, busy = false, edited = false
  const stop = history.watch('change',()=>{ edited = true })
  function report(message) {
    notice.hidden = false
    notice.textContent = message
  }
  async function run(action) {
    if (busy || disposed) return
    if (pending()) return report('Finish or cancel the current gesture or path first.')
    busy = save.disabled = open.disabled = true
    try { await action() }
    catch (error) {
      if (!disposed) report('File operation failed. ' + error.message)
    } finally { busy = save.disabled = open.disabled = false }
  }
  save.onclick = ()=>run(async()=>{
    const file = await encodeStudio({...doc,nodes:scene.root.children})
    if (disposed) return
    download(file)
    report('Download requested. Check your downloads for studio.palka.json.')
  })
  open.onclick = ()=>picker.click()
  picker.onchange = ()=>{
    const file = picker.files[0]
    picker.value = ''
    if (!file) return
    run(async()=>{
      const data = JSON.parse(await file.text())
      if (disposed) return
      const next = decodeStudio(data)
      try {
        if (next.readOnly) throw new Error('This document needs a newer Studio. Your board is unchanged.')
        if (pending()) throw new Error('Finish the current edit before opening a file.')
        if (edited && !window.confirm('Replace this edited board? Check that you have downloaded any changes you want to keep.')) return
        replace(next)
      } finally {
        if (!disposed) next.assets.dispose()
      }
    })
  }
  if (doc.sources) {
    const issues = doc.issues.length
    const embedded = doc.sources.filter(s=>s.kind==='embedded')
    const summary = issues ? 'Opened with '+issues+' unsupported entries. Their data is preserved.' : 'Document opened.'
    const update = unavailable => report(summary+(unavailable ? ' Unavailable resources: '+unavailable+'.' : ''))
    update(doc.sources.length-embedded.length)
    Promise.allSettled(embedded.map(s=>doc.assets.load(s.id))).then(results=>{
      const failed = results.filter(r=>r.status==='rejected').length
      if (failed && !disposed) update(doc.sources.length-embedded.length+failed)
    })
  }
  return {
    shortcut(event) {
      const key = event.key.toLowerCase()
      if (!(event.metaKey || event.ctrlKey) || event.altKey || !['s','o'].includes(key)) return false
      event.preventDefault()
      if (!event.repeat) (key === 's' ? save : open).click()
      return true
    },
    dispose() { disposed = true; stop() }
  }
}
