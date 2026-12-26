import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'spread-package-'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const run = (bin, args, cwd = dir) =>
  execFileSync(bin, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

try {
  const [{ filename }] = JSON.parse(
    run(
      'npm',
      ['pack', '--json', '--ignore-scripts', '--pack-destination', dir],
      process.cwd(),
    ),
  )
  const paths = run('tar', ['-tzf', filename]).trim().split('\n')
  const allow =
    /^package\/(?:LICENSE|README\.md|package\.json|demo\/index\.html|dist\/(?:widget\.mjs|(?:cli|engine|index|books|journal|orders|server|trading|widget)\.(?:d\.ts|js)))$/
  const suspicious = [
    /\/workspace|\/home\/box|file:\/\/|[A-Z]:\\Users\\/i,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|npm_|sk-[A-Za-z0-9_-]{6})[A-Za-z0-9_-]{18,}|AKIA[A-Z\d]{16}/,
    /(?:api[_-]?(?:key|secret)|private[_-]?key|password|passphrase|token|secret)\s*["']?\s*[:=]\s*["'][^"'\s]{5,}["']/i,
    /(?:^|\W)(?:0x)?[0-9a-f]{64}(?:$|\W)/i,
    /(?:https?:\/\/)[^\s/]+:[^\s/@]+@/i,
  ]
  for (const path of paths) {
    assert.ok(allow.test(path), 'Unexpected package entry ' + path)
    const source = run('tar', ['-xOzf', filename, path])
    if (suspicious.some((re) => re.test(source)))
      throw Error('Possible secret or local path in ' + path)
  }
  for (const name of [
    'LICENSE',
    'README.md',
    'demo/index.html',
    'dist/widget.js',
    'dist/widget.mjs',
    'dist/index.d.ts',
  ])
    assert.ok(paths.includes('package/' + name))
  console.log('Checked', paths.length, 'packed files')
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ private: true, type: 'module' }),
  )
  run('npm', [
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    './' + filename,
    'typescript@' + pkg.devDependencies.typescript,
    '@types/node@' + pkg.devDependencies['@types/node'],
  ])
  const binary = join(dir, 'node_modules', '.bin', pkg.name)
  assert.match(run(binary, ['--help']), /cancel-owned/)
  assert.equal(
    JSON.parse(run(binary, ['snapshot', '--fixture'])).snapshots[0].rows.length,
    10,
  )
  const consumer = `
import {SpreadEngine,fixtureSource,planOrder} from '${pkg.name}'
import {mount} from '${pkg.name}/widget'
const [snapshot]=await new SpreadEngine(['BTC/USDT'],fixtureSource()).poll()
const preview=await planOrder({symbol:'BTC/USDT',side:'buy',size:'0.0001',fixture:true})
if(snapshot.rows.length!==10||preview.live||typeof mount!=='function') throw Error('ESM check failed')
`
  writeFileSync(join(dir, 'consumer.ts'), consumer)
  run(process.execPath, ['--input-type=module', '-e', consumer])
  run('node_modules/.bin/tsc', [
    '--target',
    'ES2023',
    '--module',
    'NodeNext',
    '--strict',
    '--noEmit',
    'consumer.ts',
  ])
  console.log('Clean install, CLI, ESM and TypeScript declarations passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
