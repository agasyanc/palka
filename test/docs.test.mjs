import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

async function checkLink(file, link) {
  const [path, anchor] = link.split('#')
  const target = path ? join(dirname(file), path) : file
  await stat(target)
  if (!anchor) return
  const text = await readFile(target, 'utf8')
  const headings = [...text.matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
    heading.toLowerCase().replace(/[^\p{L}\d _-]/gu, '').replaceAll(' ', '-'))
  assert.ok(headings.includes(anchor), file + ' → ' + link)
}

test('local documentation links and section anchors resolve', async () => {
  const guides = (await readdir('docs')).filter(file => file.endsWith('.md'))
  for (const file of ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', ...guides.map(g => join('docs', g))]) {
    const source = await readFile(file, 'utf8')
    for (const [, link] of source.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(link)) continue
      await checkLink(file, link)
    }
  }
})

test('browser dependency table covers transitive imports of every built module', async () => {
  const guide = await readFile('docs/integrations.md', 'utf8')
  const table = guide.split('### Browser dependencies')[1].split('\n## ')[0]
  const names = cell => [...cell.matchAll(/`([\w-]+)`/g)].map(match => match[1])
  const documented = new Map()
  for (const row of table.split('\n').filter(line => line.startsWith('| `'))) {
    const [, modules, dependencies] = row.split('|')
    for (const name of names(modules)) {
      assert.ok(!documented.has(name), 'Duplicate row for ' + name)
      documented.set(name, names(dependencies).sort())
    }
  }

  const pkg = JSON.parse(await readFile('package.json', 'utf8'))
  const imports = new Map()
  for (const [key, entry] of Object.entries(pkg.exports)) {
    if (!entry.import) continue
    const code = await readFile(entry.import, 'utf8')
    imports.set(key.slice(2), [...code.matchAll(/['"]palka\/([\w-]+)['"]/g)].map(match => match[1]))
  }
  const readme = await readFile('README.md', 'utf8')
  assert.ok(readme.includes(imports.size + ' ES modules'), 'README module count')
  for (const name of documented.keys()) assert.ok(imports.has(name), name)
  for (const [name, direct] of imports) {
    const needed = new Set(direct)
    for (const dependency of needed) {
      assert.ok(imports.has(dependency), dependency)
      for (const child of imports.get(dependency)) needed.add(child)
    }
    assert.deepEqual(documented.get(name) ?? [], [...needed].sort(), 'Import map for palka/' + name)
  }
})

test('the browser import map covers every public JavaScript entry', async () => {
  const guide = await readFile('docs/view.md', 'utf8')
  const map = JSON.parse(guide.split('<script type="importmap">')[1].split('</script>')[0])
  const pkg = JSON.parse(await readFile('package.json', 'utf8'))
  const expected = {}
  for (const [key, entry] of Object.entries(pkg.exports)) {
    if (entry.import) expected['palka/' + key.slice(2)] = entry.import.replace('./dist/', '/palka/')
  }
  assert.deepEqual(map.imports, expected)
})

test('each gallery tab links to its source and guide section', async () => {
  const page = await readFile('index.html', 'utf8')
  const gallery = await readFile('examples/gallery.js', 'utf8')
  const tabs = [...page.matchAll(/<a href="#([\w-]+)"/g)].map(match => match[1])
  const entries = [...gallery.matchAll(/(\w+): \{\s+mount: \w+, source: '([^']+)', guide: '([^']+)'/g)]
  assert.ok(tabs.length)
  assert.deepEqual(entries.map(match => match[1]).sort(), tabs.sort())
  for (const [, , source, guide] of entries) {
    await checkLink('index.html', 'examples/' + source)
    await checkLink('index.html', 'docs/' + guide)
  }
})
