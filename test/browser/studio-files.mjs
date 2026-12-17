import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

async function studio(browser,errors) {
  const page = await browser.newPage({viewport:{width:1250,height:1000}})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const url = new URL(route.request().url())
    if (url.origin !== 'https://palka.test') return route.abort()
    return route.fulfill({path:'.'+url.pathname})
  })
  await page.goto('https://palka.test/index.html#studio')
  const board = page.locator('.studio')
  const canvas = board.locator('canvas').first()
  await canvas.focus()
  const key = name=>page.keyboard.press(name)
  const click = label=>board.getByRole('button',{name:label,exact:true}).click()
  const message = board.locator('[data-file-message]')
  async function save(shortcut=false) {
    const [download] = await Promise.all([page.waitForEvent('download'),
      shortcut ? key('ControlOrMeta+s') : click('Save')])
    assert.equal(download.suggestedFilename(),'studio.palka.json')
    return JSON.parse(await readFile(await download.path(),'utf8'))
  }
  async function open(file,shortcut=false) {
    const [picker] = await Promise.all([page.waitForEvent('filechooser'),
      shortcut ? key('ControlOrMeta+o') : click('Open')])
    await picker.setFiles({name:'drawing.palka.json',mimeType:'application/json',
      buffer:Buffer.from(typeof file==='string' ? file : JSON.stringify(file))})
  }
  return {page,board,canvas,key,click,message,save,open}
}

test('Studio files: download, close context, reopen offline, edit, undo and save again',async t=>{
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const errors = []
  const a = await studio(browser,errors)
  await a.key(']')
  await a.click('Image')
  await a.click('Convert to path')
  await a.key('v')
  await a.key('Shift+]')
  await a.click('Group')
  await a.click('Rotate 90°')
  const file = await a.save(true)
  assert.equal(file.roots.length,22)
  assert.ok(file.records.some(r=>r.type==='studio.group'))
  assert.ok(file.records.some(r=>r.data.kind==='path'))
  assert.equal(file.assets[0].kind,'embedded')
  await a.page.context().close()
  const b = await studio(browser,errors)
  await b.open(file,true)
  await b.message.filter({hasText:'Document opened'}).waitFor()
  assert.match(await b.board.locator('output').innerText(),/22 objects/)
  assert.equal(await b.board.locator('[data-do=undo]').isDisabled(),true)
  assert.deepEqual(await b.save(),file)
  await b.canvas.focus()
  await b.key(']')
  await b.key('ArrowRight')
  const edited = await b.save()
  assert.notDeepEqual(edited.roots,[])
  assert.notDeepEqual(edited.records.map(r=>r.data.transform),file.records.map(r=>r.data.transform))
  await b.click('Undo')
  assert.deepEqual(await b.save(),file)
  await b.click('Redo')
  assert.deepEqual(await b.save(),edited)
  assert.deepEqual(errors,[])
})

test('Studio files: reject damaged or future files, keep edits on cancellation and failed download',async t=>{
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const errors = []
  const {page,board,canvas,key,message,open,save} = await studio(browser,errors)
  const original = await save()
  await canvas.focus()
  await key(']')
  await key('Delete')
  await open('{')
  await message.filter({hasText:'File operation failed'}).waitFor()
  await open({version:5})
  await message.filter({hasText:'newer Studio'}).waitFor()
  await open({...original,roots:[...original.roots,original.roots[0]]})
  await message.filter({hasText:'Repeated scene node'}).waitFor()
  const dialog = page.waitForEvent('dialog').then(d=>d.dismiss())
  await open(original)
  await dialog
  await page.evaluate(()=>{
    const create = URL.createObjectURL
    URL.createObjectURL = ()=>{URL.createObjectURL=create;throw Error('Download unavailable')}
  })
  await board.locator('[data-file=save]').click()
  await message.filter({hasText:'Download unavailable'}).waitFor()
  assert.equal((await save()).roots.length,22)
  await board.locator('[data-do=undo]').click()
  assert.deepEqual(await save(),original)
  const partial = structuredClone(original)
  partial.records[0].type='plugin.missing'
  partial.metadata={custom:true}
  page.once('dialog',d=>d.accept())
  await open(partial)
  await message.filter({hasText:'unsupported'}).waitFor()
  assert.deepEqual(await save(),partial)
  await canvas.focus()
  await key('p')
  await key('a')
  await key('ControlOrMeta+s')
  await message.filter({hasText:'Finish or cancel'}).waitFor()
  assert.deepEqual(errors,[])
})
