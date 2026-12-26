import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync, spawnSync } from 'node:child_process'
import { JSDOM } from 'jsdom'
import { createProxy } from '../src/server.js'

test('loopback proxy, declarative mount, manual mount, market selection and teardown', async (t) => {
  const server = createProxy({
    symbols: ['BTC/USDT', 'ETH/USD'],
    fixture: true,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  const get = (path: string) => fetch(base + path)
  const demo = await (await get('/?embed')).text()
  assert.match(demo, /data-siebly-spread-sparkline-widget/)
  assert.equal((await get('/plan-order')).status, 404)
  assert.equal(
    (await fetch(base + '/api/snapshot', { method: 'POST' })).status,
    405,
  )
  assert.match(
    (await get('/widget.mjs')).headers.get('Content-Type')!,
    /javascript/,
  )
  const [a, b] = await Promise.all([get('/api/snapshot'), get('/api/snapshot')])
  assert.equal(a.headers.get('access-control-allow-origin'), '*')
  const data = await a.json()
  assert.deepEqual(data, await b.json())
  assert.equal(data.fixture, true)
  assert.equal(data.snapshots[0].rows[0].history.length, 40)

  const dom = new JSDOM(demo, { runScripts: 'outside-only', url: base })
  t.after(() => dom.window.close())
  const { window } = dom
  window.fetch = async (_, options) => {
    assert.equal(options?.credentials, 'omit')
    return Response.json(data)
  }
  const host = window.document.querySelector('div')!
  host.dataset.symbol = ''
  window.eval(await (await get('/widget.js')).text())
  await new Promise((resolve) => setImmediate(resolve))
  const root = host.shadowRoot!
  assert.equal(root.querySelectorAll('tbody tr').length, 10)
  assert.equal(root.querySelectorAll('svg path').length, 10)
  assert.equal(root.querySelector('b')?.textContent, '1')
  assert.equal(root.querySelector('.status')?.textContent, 'Fixture')
  const select = root.querySelector('select')!
  select.value = 'ETH/USD'
  select.dispatchEvent(new window.Event('change'))
  assert.match(root.querySelector('strong')!.textContent!, /^3,2|^3,1/)
  root.querySelector('button')!.click()
  assert.equal(root.querySelector('.status')!.textContent, 'Paused')
  window.fetch = async () => {
    throw Error('offline')
  }
  const widget = window.SieblySpreadSparklineWidget.mount('div')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(root.querySelector('.status')!.textContent, 'Offline')
  assert.equal(root.querySelector('tbody'), null)
  widget.destroy()
  assert.equal(root.childElementCount, 0)
})

test('CLI fixture JSON, preview and live rejection disclosure', () => {
  const cli = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ['dist/cli.js', ...args], {
        encoding: 'utf8',
      }),
    )
  const snapshot = cli(
    'snapshot',
    '--fixture',
    '--symbols',
    'BTC/USDT,ETH/USDT',
  )
  assert.equal(snapshot.snapshots.length, 2)
  assert.equal(snapshot.snapshots[1].rows.length, 10)
  const args = [
    'plan-order',
    '--fixture',
    '--side',
    'buy',
    '--symbol',
    'BTC/USDT',
    '--size',
    '0.0001',
  ]
  assert.equal(cli(...args).live, false)
  const live = spawnSync(process.execPath, ['dist/cli.js', ...args, '--live'], {
    encoding: 'utf8',
  })
  assert.equal(live.status, 1)
  assert.match(live.stderr, /SIEBLY referral.*0.1% builder fee/)
  assert.match(live.stderr, /without fixtures/)
})
