// Keep the GitHub/import-map build stable. Stage a self-contained npm distribution.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'

const { scripts, devDependencies, ...pkg } = JSON.parse(readFileSync('package.json', 'utf8'))
pkg.name = '@agasyanc/palka'
const stage = mkdtempSync(join(tmpdir(), 'palka-npm-'))

try {
  for (const file of [...pkg.files, 'README.md', 'LICENSE']) cpSync(file, join(stage, file), { recursive: true })
  writeFileSync(join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  for (const path of readdirSync(stage, { recursive: true })) {
    if (!/\.(?:m?js|d\.ts|html)$/.test(path)) continue
    const file = join(stage, path)
    const source = readFileSync(file, 'utf8')
    // Relative imports also work when consumers install the package under an alias.
    const result = source.replace(/(?<=['"])palka\/([\w-]+)(?=['"])/g, (_, key) => {
      if (!path.startsWith('dist' + sep)) return pkg.name + '/' + key
      const entry = pkg.exports['./' + key]
      const target = path.endsWith('.d.ts') ? entry.types.replace(/\.d\.ts$/, '.js') : entry.import
      const specifier = relative(dirname(path), target).split(sep).join('/')
      return specifier.startsWith('.') ? specifier : './' + specifier
    })
    if (result !== source) writeFileSync(file, result)
  }
  const archive = execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--silent',
    '--ignore-scripts', '--pack-destination', process.cwd()], { cwd: stage, encoding: 'utf8' }).trim()
  execFileSync(process.execPath, ['scripts/check-package.mjs', archive, pkg.name], { stdio: 'inherit' })
  console.log(archive)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
