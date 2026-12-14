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
