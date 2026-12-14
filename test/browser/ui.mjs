import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import axe from 'axe-core'

test('native controls, focus, keyboard, forms and teardown', async t => {
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`<!doctype html><html lang="en"><title>Control tests</title>
    <main><h1>Editor</h1><form><button type="button" class="host">Existing</button></form></main></html>`)
  await page.addStyleTag({ path: 'dist/ui.css' })
  await page.addScriptTag({ content: axe.source })
  const code = await readFile('dist/ui.js', 'utf8')
  await page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    const { Button, Toggle, Checkbox } = await import(url)
    URL.revokeObjectURL(url)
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
  }, code)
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
