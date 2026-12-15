import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

test('local documentation links and section anchors resolve', async () => {
  const guides = (await readdir('docs')).filter(file => file.endsWith('.md'))
  for (const file of ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', ...guides.map(g => join('docs', g))]) {
    const source = await readFile(file, 'utf8')
    for (const [, link] of source.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(link)) continue
      const [path, anchor] = link.split('#')
      const target = path ? join(dirname(file), path) : file
      await stat(target)
      if (!anchor) continue
      const text = await readFile(target, 'utf8')
      const headings = [...text.matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
        heading.toLowerCase().replace(/[^\p{L}\d _-]/gu, '').replaceAll(' ', '-'))
      assert.ok(headings.includes(anchor), file + ' → ' + link)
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
