import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import axe from 'axe-core'

async function fieldsPage(t) {
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const color = (await readFile('dist/color.js')).toString('base64')
  const number = (await readFile('dist/number.js')).toString('base64')
  const events = (await readFile('dist/events.js')).toString('base64')
  await page.setContent(`<!doctype html><html lang="en"><title>Control tests</title>
    <script type="importmap">{"imports":{"palka/events":"data:text/javascript;base64,${events}","palka/color":"data:text/javascript;base64,${color}","palka/number":"data:text/javascript;base64,${number}"}}</script>
    <main><h1>Editor</h1><form><button type="button" class="host">Existing</button></form></main></html>`)
  await page.addStyleTag({ path: 'dist/ui.css' })
  await page.addScriptTag({ content: axe.source })
  await page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    window.ui = await import(url)
    window.colors = await import('palka/color')
    URL.revokeObjectURL(url)
  }, await readFile('dist/ui.js', 'utf8'))
  return page
}

test('native controls, focus, keyboard, forms and teardown', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const { Button, Toggle, Checkbox } = ui
    const form = document.querySelector('form')
    window.events = []
    const log = value => events.push(value)
    form.onsubmit = e => { e.preventDefault(); log('submit') }
    const host = form.querySelector('button')
    const attached = new Button({ element: host, onClick: () => log('stale') })
    attached.destroy()
    attached.destroy()
    new Button({ element: host, onClick: () => log('existing') })
    const button = new Button({ label: 'Save', onClick: () => log('save') })
    const toggle = new Toggle({ label: 'Grid', onChange: log })
    const check = new Checkbox({ label: 'Snap', indeterminate: true, onChange: log })
    const tool = new Toggle({ label: 'Move', controlled: true, onChange: log })
    form.append(button.element, toggle.element, check.root, tool.element)
    Object.assign(window, { button, toggle, check, tool })
  })
  const key = k => page.keyboard.press(k)
  const events = () => page.evaluate(() => events)
  await key('Tab')
  await key('Enter')
  await key('Tab')
  assert.equal(await page.evaluate(() => document.activeElement === button.element), true)
  assert.equal(await page.evaluate(() => getComputedStyle(button.element).outlineStyle), 'solid')
  await key('Space')
  await key('Enter')
  await key('Tab')
  await key('Space')
  assert.equal(await page.getByRole('button', { name: 'Grid', pressed: true }).count(), 1)
  await key('Tab')
  assert.equal(await page.getByRole('checkbox', { name: 'Snap' }).evaluate(el => el.indeterminate), true)
  await key('Space')
  await page.getByText('Snap', { exact: true }).click()
  await key('Tab')
  await key('Enter')
  assert.equal(await page.evaluate(() => tool.pressed), false)
  assert.deepEqual(await events(), ['existing', 'save', 'save', true, true, false, true])
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.evaluate(() => { document.documentElement.style.colorScheme = 'light dark' })
    const violations = await page.evaluate(async () => (await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }
    })).violations.map(v => v.id))
    assert.deepEqual(violations, [])
  }
  await page.evaluate(() => {
    events.length = 0
    check.checked = true
    toggle.pressed = false
    tool.pressed = true
    button.disabled = true
    button.element.click()
    for (const control of [button, toggle, check]) {
      control.destroy()
      control.disabled = false
      control.element.click()
    }
  })
  assert.deepEqual(await events(), [])
  assert.equal(await page.evaluate(() => toggle.pressed), false)
})

test('fields label, describe and validate native controls and protect text drafts', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.log = []
    const select = document.createElement('select')
    const field = new ui.Field(select, { label: 'Style', description: 'Choose a style' })
    window.nameInput = new ui.Input({ label: 'Name', value: 'A',
      onBegin: initial => log.push(initial), onPreview: value => log.push(value),
      onCommit: value => log.push('commit ' + value), onCancel: () => log.push('cancel') })
    document.querySelector('main').append(field.root, nameInput.root)
    nameInput.field.error = 'Already used'
  })
  assert.equal(await page.getByRole('combobox', { name: 'Style' }).count(), 1)
  const name = page.getByRole('textbox', { name: 'Name' })
  assert.equal(await name.getAttribute('aria-invalid'), 'true')
  assert.equal(await page.getByRole('alert').textContent(), 'Already used')
  await name.focus()
  await name.blur()
  assert.deepEqual(await page.evaluate(() => log), [])
  await name.fill('B')
  assert.equal(await page.evaluate(() => nameInput.sync('C')), false)
  await name.press('Escape')
  assert.equal(await name.inputValue(), 'A')
  await name.fill('D')
  await name.press('Enter')
  assert.deepEqual(await page.evaluate(() => log), ['A', 'B', 'cancel', 'A', 'D', 'commit D'])
  await page.evaluate(() => { nameInput.field.error = null })
  assert.equal(await name.getAttribute('aria-invalid'), null)
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
})

test('mixed numbers, keyboard steps, scrubbing, composition and teardown', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.log = []
    window.width = new ui.NumberInput({ label: 'Width', prefix: 'W', unit: 'px', value: 'mixed',
      scrub: true, smallStep: 0.5, relativeMinusWhenMixed: true,
      onPreview: change => log.push(change), onCommit: () => log.push('commit'), onCancel: () => log.push('cancel') })
    document.querySelector('main').append(width.root)
  })
  const field = page.getByRole('textbox', { name: 'Width' })
  assert.equal(await field.inputValue(), '')
  assert.equal(await field.getAttribute('placeholder'), 'Mixed')
  assert.equal(await field.evaluate(e => document.getElementById(e.getAttribute('aria-describedby')).textContent), 'px')
  await field.press('Shift+ArrowUp')
  await field.press('Alt+ArrowDown')
  await field.press('Enter')
  assert.deepEqual(await page.evaluate(() => log), [{ type: 'add', delta: 10 }, { type: 'add', delta: 9.5 }, 'commit'])
  await page.evaluate(() => { width.value = 42; log.length = 0 })
  await field.focus()
  await field.dispatchEvent('compositionstart')
  await field.fill('12')
  await field.press('Enter')
  assert.equal(await page.evaluate(() => width.sync(200)), false)
  await field.dispatchEvent('compositionend')
  await field.press('Escape')
  assert.deepEqual(await page.evaluate(() => log), [{ type: 'set', value: 12 }, 'cancel'])
  assert.equal(await field.inputValue(), '42')
  await field.fill('1e')
  await field.blur()
  assert.equal(await field.inputValue(), '42')
  const box = await page.locator('.palka-scrub').boundingBox()
  await page.mouse.move(box.x + 5, box.y + 5)
  await page.mouse.down()
  await page.mouse.move(box.x + 15, box.y + 5)
  assert.equal(await field.inputValue(), '52')
  await page.evaluate(() => { width.destroy(); width.destroy() })
  await page.mouse.up()
  assert.equal(await field.inputValue(), '42')
  assert.deepEqual(await page.evaluate(() => log.slice(-2)), [{ type: 'add', delta: 10 }, 'cancel'])
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
})

test('existing input keeps its label and position across mounts and cancels invalid drafts', async t => {
  const page = await fieldsPage(t)
  const result = await page.evaluate(() => {
    const parent = document.querySelector('main')
    const element = document.createElement('input')
    element.setAttribute('aria-label', 'Opacity')
    element.value = '30'
    parent.append(element)
    const changes = []
    const before = new ui.NumberInput({ element, onCancel: () => changes.push('cancel') })
    before.input.preview('31')
    before.destroy()
    before.destroy()
    const after = new ui.NumberInput({ element, onCommit: change => changes.push(change) })
    after.input.preview('1e')
    after.commit()
    const restored = element.value
    after.input.preview('30/2')
    after.commit()
    return [restored, element.value, element.parentNode === parent, changes]
  })
  assert.deepEqual(result, ['30', '15', true, ['cancel', { type: 'set', value: 15 }]])
})

test('slider groups native keys, restores previews and exposes an accessible value', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.log = []
    window.slider = new ui.Slider({
      label: 'Opacity', value: 50, step: 0.5, showValue: true, format: n => n + '%',
      onBegin: n => log.push(['begin', n]), onPreview: n => log.push(['preview', n]),
      onCommit: n => log.push(['commit', n]), onCancel: n => log.push(['cancel', n])
    })
    document.querySelector('form').append(slider.root)
  })
  const range = page.getByRole('slider', { name: 'Opacity', exact: true })
  const events = () => page.evaluate(() => log.splice(0))
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  assert.equal(await range.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle === 'solid'), true)
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ArrowRight')
  assert.equal(await page.evaluate(() => slider.sync(12)), false)
  assert.equal(await range.getAttribute('aria-valuetext'), '51%')
  assert.deepEqual(await events(), [['begin', 50], ['preview', 50.5], ['preview', 51]])
  await page.keyboard.up('ArrowRight')
  assert.deepEqual(await events(), [['commit', 51]])
  await page.keyboard.down('ArrowLeft')
  await page.keyboard.press('Escape')
  await page.keyboard.down('ArrowLeft')
  await page.keyboard.up('ArrowLeft')
  assert.deepEqual(await events(), [['begin', 51], ['preview', 50.5], ['cancel', 51]])
  assert.equal(await range.inputValue(), '51')
  await range.press('Home')
  await range.press('End')
  assert.deepEqual(await events(), [['begin', 51], ['preview', 0], ['commit', 0], ['begin', 0], ['preview', 100], ['commit', 100]])
  for (const forcedColors of ['none', 'active']) {
    await page.emulateMedia({ forcedColors })
    assert.deepEqual(await page.evaluate(async () => (await axe.run(document)).violations.map(v => v.id)), [])
  }
  const { x, y, width, height } = await range.boundingBox()
  assert.ok(height >= 24)
  await page.mouse.move(x + width * .3, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width * .5, y + height / 2)
  await page.keyboard.press('Escape')
  await page.mouse.move(x + width * .7, y + height / 2)
  await page.mouse.up()
  assert.equal(await range.inputValue(), '100')
  assert.deepEqual((await events()).map(e => e[0]), ['begin', 'preview', 'preview', 'cancel'])
  await page.mouse.down()
  await page.mouse.move(x - 20, y)
  await page.mouse.up()
  assert.deepEqual((await events()).map(e => e[0]), ['begin', 'preview', 'preview', 'commit'])
  await page.keyboard.down('ArrowRight')
  await page.evaluate(() => slider.destroy())
  await page.keyboard.up('ArrowRight')
  await range.press('End')
  assert.deepEqual(await events(), [['begin', 0], ['preview', 0.5], ['cancel', 0]])
})

test('attached range supports change alone, blur, cancellation and repeated mounting', async t => {
  const page = await fieldsPage(t)
  const result = await page.evaluate(() => {
    const element = document.createElement('input')
    element.type = 'range'
    element.value = '20'
    element.setAttribute('aria-label', 'Volume')
    document.querySelector('form').append(element)
    const log = []
    const options = { element, onPreview: n => log.push('preview ' + n),
      onCommit: n => log.push('commit ' + n), onCancel: n => log.push('cancel ' + n) }
    new ui.Slider(options).destroy()
    const slider = new ui.Slider(options)
    const send = type => element.dispatchEvent(new Event(type))
    element.value = '40'
    send('change')
    element.value = '50'
    send('input')
    send('blur')
    send('change')
    element.value = '80'
    send('input')
    send('pointercancel')
    send('change')
    element.value = '60'
    send('input')
    slider.disabled = true
    return [slider.root === element, element.value, log]
  })
  assert.deepEqual(result, [true, '50', ['preview 40', 'commit 40', 'preview 50', 'commit 50',
    'preview 80', 'cancel 50', 'preview 60', 'cancel 50']])
})

test('color fields protect mixed drafts, validate, commit once and cancel native previews', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.log = []
    window.fill = new ui.ColorInput({
      label: 'Fill', value: new colors.Color('#abc'), mixed: { rgb: true }, alpha: true,
      onBegin: () => log.push('begin'), onPreview: c => log.push(c.type),
      onCommit: c => log.push('commit ' + c.type), onCancel: () => log.push('cancel')
    })
    document.querySelector('form').append(fill.root)
  })
  const hex = page.getByRole('textbox', { name: 'Fill hex value' })
  const opacity = page.getByRole('textbox', { name: 'Fill opacity, %' })
  const events = () => page.evaluate(() => log.splice(0))
  assert.equal(await hex.getAttribute('placeholder'), 'Mixed')
  await opacity.fill('25')
  await opacity.press('Enter')
  assert.deepEqual(await events(), ['begin', 'alpha', 'commit alpha'])
  assert.equal(await hex.inputValue(), '')
  await hex.fill('#1234')
  assert.equal(await page.evaluate(() => fill.sync(new colors.Color('#fff'))), false)
  assert.equal(await opacity.inputValue(), '26.67')
  await hex.press('Escape')
  assert.equal(await opacity.inputValue(), '25')
  assert.deepEqual(await events(), ['begin','set','cancel'])
  await hex.fill('#ff0000')
  await hex.press('Tab')
  assert.deepEqual(await events(), ['begin','rgb','commit rgb'])
  await opacity.fill('30oops')
  await opacity.press('Enter')
  assert.equal(await opacity.getAttribute('aria-invalid'), 'true')
  assert.match(await page.getByRole('alert').textContent(), /percentage/)
  await opacity.press('Escape')
  assert.equal(await opacity.inputValue(), '25')
  assert.deepEqual(await events(), [])
  await page.evaluate(() => {
    fill.element.value = '#001122'
    fill.element.dispatchEvent(new Event('input'))
    fill.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    fill.element.dispatchEvent(new Event('change'))
  })
  assert.deepEqual(await events(), ['begin','rgb','cancel'])
  assert.equal(await hex.inputValue(), '#ff0000')
  for (const forcedColors of ['none', 'active']) {
    await page.emulateMedia({ forcedColors })
    assert.deepEqual(await page.evaluate(async () => (await axe.run(document)).violations.map(v => v.id)), [])
  }
  await hex.fill('ff000080')
  await page.evaluate(() => fill.destroy())
  assert.deepEqual(await events(), ['begin','set','cancel'])
})

test('native select keeps focus across option updates and uses browser keyboard navigation', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.log = []
    window.choices = [
      { value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta', disabled: true },
      { label: 'More', options: [{ value: 'c', label: 'Charlie' }, { value: 'd', label: 'Delta' }] }
    ]
    window.select = new ui.Select({ label: 'Layer', options: choices, onChange: v => log.push(v) })
    document.querySelector('form').append(select.root, document.createElement('input'))
    select.root.nextElementSibling.setAttribute('aria-label', 'Next field')
  })
  const field = page.getByRole('combobox', { name: 'Layer' })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  assert.equal(await field.evaluate(e => e === document.activeElement && getComputedStyle(e).outlineStyle === 'solid'), true)
  await page.keyboard.press('d')
  assert.equal(await field.inputValue(), 'd')
  // macOS delegates arrows on collapsed selects to its native popup. Exercise
  // native list navigation in a visible single-select list on every platform.
  await field.evaluate(el => { el.size = 4 })
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => select.value), 'c')
  await page.keyboard.press('End')
  await page.evaluate(() => { select.element.size = 0 })
  assert.deepEqual(await page.evaluate(() => log.splice(0)), ['d','a','c','d'])
  assert.deepEqual(await page.evaluate(() => {
    const observer = new MutationObserver(() => {})
    observer.observe(select.element, { childList: true, subtree: true, attributes: true })
    select.setOptions(choices)
    const changes = observer.takeRecords().length
    observer.disconnect()
    select.setOptions([{ value: 'd', label: 'Renamed' }, ...choices.slice(0, 2)])
    const kept = [select.value, select.element.selectedOptions[0].textContent]
    select.setOptions([{ value: 'd', label: 'Renamed', disabled: true }, choices[0]])
    if (select.value !== 'a') throw new Error('Disabled selection was retained')
    select.setOptions([choices[1], choices[0]])
    return [changes, kept, select.value, document.activeElement === select.element, log]
  }), [0, ['d','Renamed'], 'a', true, []])
  await page.keyboard.press('Tab')
  assert.equal(await field.evaluate(e => e === document.activeElement), false)
  await page.keyboard.press('Shift+Tab')
  assert.equal(await field.evaluate(e => e === document.activeElement), true)
  for (const forcedColors of ['none', 'active']) {
    await page.emulateMedia({ forcedColors })
    assert.deepEqual(await page.evaluate(async () => (await axe.run(document)).violations.map(v => v.id)), [])
  }
})

test('select supports mixed, empty values, disabled groups, attachment and teardown', async t => {
  const page = await fieldsPage(t)
  assert.deepEqual(await page.evaluate(() => {
    const events = []
    const control = new ui.Select({ label: 'Style', hideLabel: true, placeholder: 'Mixed',
      options: [{ value: 'bold', label: 'Bold' }], onChange: v => events.push(v) })
    const el = control.element
    document.querySelector('form').append(control.root)
    const initial = [control.value, el.selectedOptions[0].textContent, el.getAttribute('aria-label')]
    control.sync('bold')
    control.setOptions([])
    const cleared = control.value
    control.setOptions([{ value: 'light', label: 'Light' }])
    const missing = control.sync('removed')
    control.destroy()
    const attached = new ui.Select({ element: el, onChange: v => events.push(v) })
    attached.setOptions([{ value: '', label: 'Default' }, { label: 'Locked', disabled: true,
      options: [{ value: 'b', label: 'Bold' }] }])
    const change = () => el.dispatchEvent(new Event('change'))
    attached.sync('b')
    change()
    attached.sync('')
    change()
    attached.disabled = true
    change()
    attached.destroy()
    el.disabled = false
    change()
    return [initial, cleared, missing, attached.root === el, attached.value, events]
  }), [[null, 'Mixed','Style'], null, false, true, '', ['']])
})

test('popover closes before its dialog, restores focus and respects outside clicks', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const dialog = document.createElement('dialog')
    dialog.innerHTML = '<button id="open">Show</button><button id="next">Next</button>'
    document.body.append(dialog)
    dialog.showModal()
    window.events = []
    const content = document.createElement('div')
    content.innerHTML = '<button>Inside</button>'
    window.popup = new ui.Popover({ content, focus: 'first', onClose: reason => events.push(reason) })
    const trigger = dialog.querySelector('#open')
    trigger.onclick = () => popup.toggle(trigger)
  })
  await page.click('#open')
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Inside')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !popup.isOpen)
  assert.deepEqual(await page.evaluate(() => [document.querySelector('dialog').open, document.activeElement.id, events]), [true, 'open', ['escape']])
  await page.click('#open')
  await page.click('#open')
  await page.waitForFunction(() => !popup.isOpen)
  await page.evaluate(() => { events.length = 0 })
  await page.click('#open')
  await page.click('#next')
  await page.waitForFunction(() => !popup.isOpen)
  assert.deepEqual(await page.evaluate(() => [document.activeElement.id, events]), ['next', ['outside']])
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.querySelector('dialog').open), false)
})

test('popover follows virtual anchors, constrains overflow and releases observers', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const content = document.createElement('div')
    content.style.cssText = 'width:120px;height:300px;padding:0;border:0'
    window.anchor = { x: 200, y: 150, width: 10, height: 10 }
    window.events = []
    window.popup = new ui.Popover({ content, mode:'manual', onClose: reason => events.push(reason),
      boundary: () => ({ x: 0, y: 0, width: 300, height: 200 }) })
    popup.open(() => anchor)
  })
  assert.deepEqual(await page.evaluate(() => {
    const {x,y,width,height} = popup.element.getBoundingClientRect()
    return [x,y,width,height]
  }), [172,8,120,142])
  await page.evaluate(() => { anchor.x = 40; popup.update(); popup.update() })
  await page.waitForFunction(() => popup.element.getBoundingClientRect().x === 40)
  await page.evaluate(() => { anchor = null; popup.update() })
  await page.waitForFunction(() => !popup.isOpen)
  await page.evaluate(() => { const trigger = document.querySelector('.host'); popup.open(trigger); trigger.remove() })
  await page.waitForFunction(() => !popup.isOpen)
  assert.deepEqual(await page.evaluate(() => {
    popup.open({x: 10,y: 10})
    popup.update()
    popup.destroy()
    popup.destroy()
    popup.open({x: 0,y: 0})
    return [events, popup.element.isConnected, popup.element.style.left]
  }), [['anchor-removed','anchor-removed','destroy'], false, ''])
})

test('popover fits the first frame after a width constraint wraps its text', async t => {
  const page = await fieldsPage(t)
  const bottom = await page.evaluate(() => {
    const content = document.createElement('div')
    content.style.cssText = 'width:max-content;font:16px/24px monospace;border:0;padding:0'
    content.textContent = 'Grid settings and snapping options'
    const panel = new ui.Popover({ content, boundary: () => ({ x:0, y:0, width:160, height:300 }) })
    panel.open({ x:159, y:299 })
    const bounds = content.getBoundingClientRect()
    panel.destroy()
    return bounds.bottom
  })
  assert.equal(bottom, 292)
})

test('viewport boundary excludes space reserved for scrollbars', async t => {
  const page = await fieldsPage(t)
  const inset = await page.evaluate(() => {
    const root = document.documentElement
    root.style.scrollbarGutter = 'stable'
    root.style.overflowY = 'scroll'
    const content = document.createElement('div')
    content.textContent = 'Grid settings'
    const panel = new ui.Popover({ content })
    panel.open({ x:root.clientWidth - 1, y:100 })
    const gap = root.getBoundingClientRect().right - content.getBoundingClientRect().right
    panel.destroy()
    return gap
  })
  assert.equal(inset, 8)
})

test('command menu handles navigation, disabled actions, nested focus, Tab and teardown', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const trigger = document.querySelector('.host')
    trigger.insertAdjacentHTML('afterend', '<button id="next" type="button">Next</button>')
    window.calls = []
    window.commands = [{ label:'Delete', disabled:true, action: () => calls.push('bad') },
      { divider:true }, { label:'Align', children:[{label:'Left',action: () => calls.push('left')}] },
      { label:'Copy', action: () => calls.push('copy') }]
    window.menu = new ui.MenuButton(trigger, { label:'Commands', items: () => commands })
  })
  const press = key => page.keyboard.press(key)
  const focused = () => page.evaluate(() => document.activeElement.firstElementChild?.textContent ?? document.activeElement.textContent)
  await page.focus('.host')
  await press('ArrowUp')
  assert.equal(await focused(), 'Copy')
  await press('ArrowDown')
  assert.equal(await focused(), 'Delete')
  await press('Enter')
  assert.deepEqual(await page.evaluate(() => calls), [])
  await press('a')
  assert.equal(await focused(), 'Align')
  await press('ArrowRight')
  assert.equal(await focused(), 'Left')
  assert.equal(await page.locator('[aria-expanded=true]').count(), 2)
  assert.deepEqual(await page.evaluate(async () => (await axe.run(document, {
    runOnly: {type:'tag', values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}
  })).violations.map(v => v.id)), [])
  await press('Escape')
  assert.equal(await focused(), 'Align')
  await press('ArrowRight')
  await press('ArrowLeft')
  assert.equal(await focused(), 'Align')
  await press('Enter')
  await press('Space')
  assert.deepEqual(await page.evaluate(() => calls), ['left'])
  assert.equal(await focused(), 'Existing')
  assert.equal(await page.locator('[role=menu]').count(), 0)
  await page.evaluate(() => commands.pop())
  await press('Enter')
  await press('End')
  assert.equal(await focused(), 'Align')
  await press('Home')
  assert.equal(await focused(), 'Delete')
  await press('Tab')
  assert.equal(await focused(), 'Next')
  await page.click('.host')
  await page.evaluate(() => menu.destroy())
  assert.equal(await page.getAttribute('.host', 'aria-haspopup'), null)
  assert.equal(await page.getAttribute('.host', 'aria-expanded'), null)
  await page.click('.host')
  assert.equal(await page.locator('[role=menu]').count(), 0)
})

test('context menu binds pointer and keyboard, reports errors and releases its host', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.calls = []
    window.menu = new ui.ContextMenu({ label:'Canvas', target:document.querySelector('.host'),
      items:[{label:'Edit', action:async () => { throw Error('failed') }}],
      onError: error => calls.push([error.message, menu.isOpen]) })
  })
  await page.click('.host', {button:'right'})
  await page.click('[role=menuitem]')
  assert.deepEqual(await page.evaluate(() => calls), [['failed',false]])
  await page.focus('.host')
  await page.keyboard.press('Shift+F10')
  assert.equal(await page.locator('[role=menuitem]:focus').count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.host:focus').count(), 1)
  await page.evaluate(() => menu.destroy())
  await page.keyboard.press('Shift+F10')
  assert.equal(await page.locator('[role=menu]').count(), 0)
})

test('toolbar uses one tab stop, leaves activation to buttons and restores host markup', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const host = document.createElement('div')
    host.innerHTML = '<button>Move</button><button disabled>Disabled</button><button hidden>Hidden</button><button tabindex="-1">Pen</button>'
    const after = document.createElement('button')
    after.textContent = 'After'
    document.querySelector('main').append(host, after)
    window.bar = new ui.Toolbar({ element: host, label: 'Tools' })
    window.count = 0
    host.onclick = () => count++
  })
  const focus = () => page.evaluate(() => document.activeElement.textContent)
  const press = k => page.keyboard.press(k)
  await press('Tab')
  await press('Tab')
  assert.equal(await focus(), 'Move')
  await press('ArrowRight')
  assert.equal(await focus(), 'Pen')
  assert.equal(await page.evaluate(() => count), 0)
  await press('Space')
  await press('Enter')
  assert.equal(await page.evaluate(() => count), 2)
  await press('Tab')
  assert.equal(await focus(), 'After')
  await press('Shift+Tab')
  assert.equal(await focus(), 'Pen')
  await press('ArrowRight')
  assert.equal(await focus(), 'Move')
  await press('End')
  assert.equal(await focus(), 'Pen')
  await press('Home')
  await page.evaluate(() => { bar.element.children[1].disabled = false; bar.element.dir = 'rtl' })
  await press('ArrowRight')
  assert.equal(await focus(), 'Pen')
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
  assert.deepEqual(await page.evaluate(() => {
    bar.destroy()
    bar.destroy()
    return [bar.element.getAttribute('role'), ...Array.from(bar.element.children, e => e.getAttribute('tabindex'))]
  }), [null, null, null, null, '-1'])
})

test('vertical toolbar handles changing controls without stealing focus from outside or fields', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.bar = new ui.Toolbar({ label: 'Actions', orientation: 'vertical' })
    document.querySelector('main').append(bar.element)
    for (const label of ['One', 'Two', 'Three']) bar.add(new ui.Button({ label }).element)
    bar.separator()
    bar.element.firstChild.focus()
  })
  const focus = () => page.evaluate(() => document.activeElement.textContent)
  await page.keyboard.press('ArrowDown')
  assert.equal(await focus(), 'Two')
  await page.evaluate(() => document.activeElement.remove())
  assert.equal(await focus(), 'Three')
  await page.evaluate(() => { document.activeElement.disabled = true })
  assert.equal(await focus(), 'One')
  await page.evaluate(() => {
    document.querySelector('.host').focus()
    bar.element.firstChild.hidden = true
    bar.element.append(new ui.Button({ label: 'Four' }).element)
  })
  assert.equal(await focus(), 'Existing')
  await page.keyboard.press('Tab')
  assert.equal(await focus(), 'Four')
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'number'
    input.value = '10'
    bar.element.append(input)
    input.focus()
  })
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.evaluate(() => document.activeElement.value), '11')
})

test('TextInput commits Chrome composition once, routes mobile edits and releases its buffer', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    const { TextInput } = await import(url)
    URL.revokeObjectURL(url)
    window.events = []
    const input = window.buffer = new TextInput({
      label: 'Board text',
      onText: text => events.push(text),
      onCompositionStart: () => events.push('start'),
      onCompositionEnd: text => events.push(['end', text]),
      onEdit: edit => { events.push(edit); return true }
    })
    input.attach(document.querySelector('main'))
    input.position(21.3, 37.6)
    input.focus()
  }, await readFile('dist/text-input.js', 'utf8'))
  assert.deepEqual(await page.evaluate(() => [buffer.focused, buffer.element.tabIndex,
    buffer.element.getAttribute('aria-label'), buffer.element.style.left, buffer.element.style.top]),
    [true, -1, 'Board text', '21px', '38px'])
  const session = await page.context().newCDPSession(page)
  const compose = text => session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  await compose('ni')
  await compose('你')
  assert.deepEqual(await page.evaluate(() => events), ['start'])
  await session.send('Input.insertText', { text: '你' })
  await page.keyboard.insertText('🙂')
  await page.keyboard.press('Enter')
  assert.deepEqual(await page.evaluate(() => events), ['start', '你', ['end','你'], '🙂', 'insertLineBreak'])
  await compose('cancel')
  await compose('')
  assert.deepEqual(await page.evaluate(() => events.slice(-2)), ['start', ['end','']])
  assert.deepEqual(await page.evaluate(() => {
    buffer.destroy()
    buffer.destroy()
    return [buffer.element.isConnected, buffer.focused]
  }), [false, false])
})

test('TextInput preserves a host-owned field and ignores late composition after reset', async t => {
  const page = await fieldsPage(t)
  const result = await page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    const { TextInput } = await import(url)
    URL.revokeObjectURL(url)
    const field = document.createElement('textarea')
    field.style.left = '5px'
    document.body.append(field)
    const received = []
    const input = new TextInput({ element: field, onText: text => received.push(text) })
    input.position(15, 50)
    input.focus()
    field.dispatchEvent(new CompositionEvent('compositionstart'))
    field.value = 'draft'
    input.reset()
    field.dispatchEvent(new CompositionEvent('compositionend', { data: 'old' }))
    field.value = 'next'
    field.dispatchEvent(new InputEvent('input'))
    input.destroy()
    field.value = 'after'
    field.dispatchEvent(new InputEvent('input'))
    return [received, field.style.left, field.style.top, field.isConnected, field.value]
  }, await readFile('dist/text-input.js', 'utf8'))
  assert.deepEqual(result, [['next'], '5px', '', true, 'after'])
})

test('Panel requests layout changes and Tabs keep fields, focus and selection', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.trigger = document.querySelector('.host')
    window.panel = new ui.Panel({ title: 'Inspector', trigger, visible: false,
      onRequestVisible: value => { window.requested = value } })
    document.querySelector('main').append(panel.element)
    window.tabs = new ui.Tabs({ label: 'Style' })
    panel.body.append(tabs.element)
    window.fill = tabs.add({ id: 'fill', label: 'Fill' })
    fill.panel.innerHTML = '<input aria-label="Opacity" value="50">'
    tabs.add({ id: 'skip', label: 'Skip', disabled: true })
    window.stroke = tabs.add({ id: 'stroke', label: 'Stroke' })
    stroke.panel.textContent = 'Stroke settings'
    trigger.click()
  })
  assert.deepEqual(await page.evaluate(() => [requested, panel.visible]), [true, false])
  await page.evaluate(() => { panel.visible = true; fill.button.focus() })
  await page.keyboard.press('ArrowRight')
  assert.deepEqual(await page.evaluate(() => [tabs.selected, stroke.button === document.activeElement, fill.panel.hidden]), ['stroke', true, true])
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.evaluate(() => fill.panel.firstChild.value), '50')
  await page.keyboard.press('End')
  await page.evaluate(() => tabs.remove('stroke'))
  assert.equal(await page.evaluate(() => fill.button === document.activeElement), true)
  await page.evaluate(() => { panel.closeButton.focus(); panel.closeButton.click(); panel.visible = requested })
  assert.deepEqual(await page.evaluate(() => [trigger === document.activeElement, trigger.getAttribute('aria-expanded')]), [true, 'false'])
  await page.evaluate(() => { tabs.destroy(); panel.destroy(); trigger.click() })
  assert.equal(await page.evaluate(() => requested), false)
})

test('Tabs manual activation, vertical navigation and independent ids', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.tabs = new ui.Tabs({ label: 'Views', activation: 'manual', orientation: 'vertical' })
    document.querySelector('main').append(tabs.element)
    window.a = tabs.add({ id: 'a', label: 'A' })
    window.b = tabs.add({ id: 'b', label: 'B' })
    a.button.focus()
  })
  await page.keyboard.press('ArrowDown')
  assert.deepEqual(await page.evaluate(() => [tabs.selected, b.button === document.activeElement]), ['a', true])
  await page.keyboard.press('Space')
  assert.equal(await page.evaluate(() => tabs.selected), 'b')
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement === a.panel), true)
  assert.equal(await page.evaluate(() => new ui.Tabs({ label: 'Other' }).add({ id: 'a', label: 'A' }).panel.id !== a.panel.id), true)
})

test('Dialog handles native dismissal, focus, rapid reopen and locked dialogs', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.count = 0
    window.d = new ui.Dialog({ title: 'Save', onClose: () => count++ })
    d.body.innerHTML = '<input autofocus aria-label="Name">'
    document.querySelector('.host').focus()
    d.open()
    d.close()
    d.open()
  })
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
  assert.equal(await page.evaluate(() => d.body.firstChild === document.activeElement), true)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => count === 2)
  assert.equal(await page.evaluate(() => document.activeElement.matches('.host')), true)
  await page.evaluate(() => {
    window.locked = new ui.Dialog({ title: 'Waiting', closable: false })
    document.querySelector('main').append(locked.element)
    locked.open()
  })
  await page.keyboard.press('Escape')
  await page.mouse.click(1, 1)
  assert.equal(await page.evaluate(() => locked.isOpen), true)
  await page.evaluate(() => locked.close())
  assert.equal(await page.evaluate(() => locked.element.isConnected), true)
  await page.evaluate(() => { locked.destroy(); d.open() })
  await page.mouse.click(1, 1)
  assert.equal(await page.evaluate(() => count), 3)
})

test('Tooltip describes keyboard focus, preserves other descriptions and handles Escape inside Dialog', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const dialog = window.dialog = new ui.Dialog({ title: 'Tools' })
    const trigger = window.trigger = document.querySelector('.host')
    dialog.body.innerHTML = '<p id="help">Choose a tool</p>'
    dialog.body.append(trigger)
    trigger.title = 'Native hint'
    trigger.setAttribute('aria-describedby', 'help')
    window.tip = new ui.Tooltip({ trigger, text: 'Draw', shortcut: 'P' })
    dialog.open()
  })
  await page.keyboard.press('Tab')
  assert.deepEqual(await page.evaluate(() => [
    tip.isOpen, trigger.title, trigger.getAttribute('aria-describedby') === 'help ' + tip.element.id,
    tip.element.textContent, tip.element.closest('dialog') === dialog.element
  ]), [true, '', true, 'Draw P', true])
  await page.evaluate(() => tip.update('View only'))
  assert.equal(await page.getByRole('tooltip').innerText(), 'View only')
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
  await page.keyboard.press('Escape')
  assert.deepEqual(await page.evaluate(() => [
    tip.isOpen, trigger === document.activeElement, dialog.isOpen, trigger.getAttribute('aria-describedby')
  ]), [false, true, true, 'help'])
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => dialog.isOpen), false)
  await page.evaluate(() => { tip.destroy(); tip.destroy() })
  assert.equal(await page.evaluate(() => trigger.title), 'Native hint')
})

test('Tooltip hover delay, movement, nearby triggers, touch and teardown', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    const trigger = window.trigger = document.querySelector('.host')
    const next = window.next = trigger.cloneNode(true)
    trigger.after(next)
    next.textContent = 'Other'
    window.first = new ui.Tooltip({ trigger, text: 'One', delay: 150 })
    window.second = new ui.Tooltip({ trigger: next, text: 'Two', delay: 60000 })
    trigger.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' }))
  })
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => first.isOpen), false)
  await page.getByText('Existing').hover()
  assert.equal(await page.evaluate(() => first.isOpen), false)
  await page.getByRole('tooltip').hover()
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => first.isOpen), true)
  await page.getByText('Other').hover()
  assert.deepEqual(await page.evaluate(() => [first.isOpen, second.isOpen, document.querySelectorAll('[role=tooltip]').length]), [false, true, 1])
  await page.evaluate(() => next.remove())
  await page.waitForFunction(() => !second.isOpen)
  assert.equal(await page.evaluate(() => next.hasAttribute('aria-describedby')), false)
  await page.getByText('Existing').hover()
  await page.evaluate(() => first.destroy())
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => document.querySelector('[role=tooltip]')), null)
})

async function toastPage(t) {
  const page = await fieldsPage(t)
  await page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    const { Notifications } = await import(url)
    URL.revokeObjectURL(url)
    window.notices = new Notifications()
    window.host = document.querySelector('.host')
    host.focus()
  }, await readFile('dist/notifications.js', 'utf8'))
  return page
}

test('ToastRegion announces only messages and keeps keyboard actions and focus usable', async t => {
  const page = await toastPage(t)
  await page.evaluate(() => {
    window.region = new ui.ToastRegion({ notifications: notices })
    region.mount()
    window.calls = 0
    notices.warning('Draft waiting', { id: 'draft', duration: 0, actions: [
      { label: 'Recover', onClick: () => { calls++ } },
      { label: 'Backup', href: 'https://example.org/backup' }
    ] })
    notices.error('Save failed', { duration: 0 })
  })
  assert.equal(await page.evaluate(() => document.activeElement === host), true)
  assert.equal(await page.getByRole('status').textContent(), 'Draft waiting')
  assert.equal(await page.getByRole('alert').textContent(), 'Save failed')
  assert.equal(await page.getByRole('link', { name: 'Backup' }).getAttribute('href'), 'https://example.org/backup')
  assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map(v => v.id)), [])
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => calls), 1)
  await page.evaluate(() => {
    window.old = document.activeElement
    notices.update('draft', { message: 'New draft' })
  })
  assert.equal(await page.evaluate(() => old === document.activeElement), true)
  await page.evaluate(() => { notices.update('draft', { actions: [] }); old.click() })
  assert.equal(await page.evaluate(() => calls), 1)
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Dismiss notification')
  await page.keyboard.press('Space')
  assert.deepEqual(await page.evaluate(() => [notices.items.length, document.activeElement === host]), [1, true])
})

test('ToastRegion counts visible time, combines hover, focus and visibility, and queues fairly', async t => {
  const page = await toastPage(t)
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
  await page.evaluate(() => {
    window.region = new ui.ToastRegion({ notifications: notices, limit: 1 })
    notices.info('First', { id: 'first', duration: 1000 })
    notices.info('Queued', { id: 'second', duration: 100 })
    window.hidden = value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  await page.clock.runFor(2000)
  await page.evaluate(() => region.mount())
  await page.clock.runFor(700)
  await page.evaluate(() => {
    window.first = region.element.firstElementChild
    first.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    first.querySelector('button').focus()
    first.dispatchEvent(new PointerEvent('pointerleave'))
  })
  await page.clock.runFor(2000)
  await page.evaluate(() => { hidden(true); host.focus() })
  await page.clock.runFor(2000)
  await page.evaluate(() => hidden(false))
  await page.clock.runFor(299)
  assert.equal(await page.evaluate(() => first.isConnected && notices.items.length === 2), true)
  await page.clock.runFor(1)
  assert.equal(await page.getByRole('status').textContent(), 'Queued')
  await page.clock.runFor(50)
  await page.evaluate(() => notices.update('second', { message: 'New version', duration: 300 }))
  await page.clock.runFor(299)
  assert.equal(await page.getByRole('status').textContent(), 'New version')
  await page.clock.runFor(1)
  assert.equal(await page.evaluate(() => notices.items.length), 0)
})

test('Toast supports persistent messages, safe text and links, modal hosts and teardown', async t => {
  const page = await toastPage(t)
  await page.evaluate(() => {
    window.dialog = new ui.Dialog({ title: 'Review' })
    dialog.open()
    window.toastCloseCount = 0
    window.toast = new ui.Toast({ message: '<b>Review</b>', duration: 0, actions: [
      { label: 'Unsafe', href: 'javascript:alert(1)' }
    ], onClose: () => { toastCloseCount++ } })
    toast.mount(dialog.body)
    window.region = new ui.ToastRegion({ notifications: notices })
    region.mount()
    notices.info('Short', { duration: 25 })
    region.destroy()
    notices.info('Another')
  })
  await page.waitForTimeout(100)
  assert.equal(await page.getByRole('status').textContent(), '<b>Review</b>')
  assert.equal(await page.locator('.palka-toast a, .palka-toast b').count(), 0)
  assert.deepEqual(await page.evaluate(() => [notices.items.length, region.element.childElementCount]), [2, 0])
  await page.evaluate(() => { toast.closeButton.click(); toast.close() })
  assert.equal(await page.evaluate(() => toastCloseCount), 1)
})

test('DomCursor binds SVG locally, respects forced colors and restores inline styles', async t => {
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const imports = {}
  for (const name of ['events', 'input', 'dom']) {
    imports['palka/' + name] = 'data:text/javascript;base64,' + (await readFile('dist/' + name + '.js')).toString('base64')
  }
  await page.setContent(`<script type="importmap">${JSON.stringify({ imports })}</script>
    <svg style="cursor: help !important"></svg>`)
  const css = () => page.evaluate(() => document.querySelector('svg').style.cursor)
  await page.evaluate(async () => {
    const { Cursor, CursorTheme } = await import('palka/input')
    const { DomCursor } = await import('palka/dom')
    const theme = new CursorTheme()
    window.cursor = new Cursor('rotate')
    window.binding = new DomCursor(document.querySelector('svg'), cursor, { theme })
    theme.register('rotate', { url: 'a.png', variants: [{ url: 'b.png', density: 2 }],
      hotspot: { x: 2, y: 3 }, fallback: 'crosshair' })
  })
  assert.match(await css(), /image-set.* 2 3, crosshair/)
  await page.emulateMedia({ forcedColors: 'active' })
  await page.waitForFunction(() => document.querySelector('svg').style.cursor === 'default')
  await page.evaluate(() => cursor.set('grab'))
  assert.equal(await css(), 'grab')
  await page.evaluate(() => { binding.dispose(); binding.dispose(); cursor.set('copy') })
  assert.equal(await css(), 'help')
  assert.equal(await page.evaluate(() => document.querySelector('svg').style.getPropertyPriority('cursor')), 'important')
})

test('compact formatted inputs retain precision across focus, steps and cancellation', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    document.body.className = 'palka-compact'
    window.field = new ui.NumberInput({label:'Width', value:1.23456, format:n => n.toFixed(2)})
    document.body.append(field.root)
  })
  const input = page.locator('.palka-input-control')
  assert.equal((await page.locator('.palka-input').boundingBox()).height, 28)
  assert.equal(await input.inputValue(), '1.23')
  await input.focus()
  await input.blur()
  assert.equal(await page.evaluate(() => field.value), 1.23456)
  await input.press('ArrowUp')
  assert.equal(await input.inputValue(), '2.23')
  await input.press('Enter')
  assert.equal(await page.evaluate(() => field.value), 1.23456 + 1)
  await input.fill('99')
  await input.press('Escape')
  assert.equal(await input.inputValue(), '2.23')
})

test('splitter handles fast releases, pointer cancellation, keys and teardown', async t => {
  const page = await fieldsPage(t)
  await page.evaluate(() => {
    window.size = 50
    window.log = []
    window.split = new ui.Splitter({
      label:'Height', orientation:'horizontal', min:20, max:()=>80, scale:()=>-1,
      value:()=>size, onPreview:n=>window.preview=n, onCommit:n=>log.push(window.size=n)
    })
    document.body.append(split.element)
    window.send = (name,y,target=split.element) => target.dispatchEvent(
      new PointerEvent(name,{pointerId:72,clientY:y,pointerType:'touch',bubbles:true}))
    send('pointerdown',50)
    send('pointermove',60)
    if (preview !== 40) throw Error('missing preview')
    send('pointercancel',60)
    if (preview !== 50) throw Error('missing rollback')
    send('pointerdown',50)
    send('lostpointercapture',50)
    send('pointerup',65,document.body)
  })
  const handle = page.getByRole('separator')
  await handle.press('Shift+ArrowUp')
  await handle.press('End')
  assert.equal(await handle.getAttribute('aria-valuenow'),'80')
  await page.evaluate(() => split.destroy())
  await handle.press('Home')
  assert.deepEqual(await page.evaluate(() => log),[35,40,80])
})
