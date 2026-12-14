// Exercise the actual packed files outside the repository and its node_modules.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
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

  const root = join(dir, 'node_modules', pkg.name)
  const installed = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(installed.version, pkg.version)
  assert.deepEqual(installed.exports, pkg.exports)
  assert.equal(installed.license, 'MIT')
  for (const file of ['LICENSE', 'README.md', 'index.html', 'examples/gallery.js', 'docs/assets/palka-dark.png', 'docs/assets/palka-light.png',
    'examples/layers/index.html', 'examples/board.mjs']) {
    assert.deepEqual(readFileSync(join(root, file)), readFileSync(file), file)
  }

  const entries = Object.keys(pkg.exports).map(key => pkg.name + key.slice(1))
  const imports = entries.map((name, i) => `export * as entry${i} from '${name}'`).join('\n')
  writeFileSync(join(dir, 'consumer.ts'), imports)
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--strict', '--noEmit',
    '--target', 'ES2020', '--module', 'NodeNext', 'consumer.ts'], { cwd: dir, stdio: 'inherit' })
  execFileSync(process.execPath, ['--input-type=module', '--eval', imports], { cwd: dir, stdio: 'inherit' })
  console.log(`Verified ${pkg.name}@${pkg.version}: ${entries.length} ESM entries and their declarations`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
