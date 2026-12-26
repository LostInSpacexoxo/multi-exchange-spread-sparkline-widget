import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import nock from 'nock'
import './mock.js'
import { planOrder, cancelOwned, type OrderOptions } from '../src/orders.js'
import { reserve, finish } from '../src/journal.js'

const home = mkdtempSync(join(tmpdir(), 'spread-'))
process.env.HOME = home
after(() => rmSync(home, { recursive: true, force: true }))
const options: OrderOptions = {
  symbol: 'BTC/USDT',
  side: 'buy',
  size: '0.0001',
  fixture: true,
}

test('preview is the default and invalid orders fail closed', async () => {
  const preview = await planOrder(options)
  assert.equal(preview.live, false)
  assert.equal(preview.price, '65003.7136')
  const sell = await planOrder({ ...options, side: 'sell' })
  assert.equal(sell.venue, 'kucoin')
  assert.equal(sell.price, '64996.3583')
  for (const size of ['1', '-1', '1e-5', '0', 'NaN', '0.0000000000001'])
    await assert.rejects(planOrder({ ...options, size }))
  await assert.rejects(planOrder({ ...options, limit: '1' }), /price limit/)
  await assert.rejects(
    planOrder({ ...options, live: true, limit: '65000', venue: 'binance' }),
    /without fixtures/,
  )
  delete process.env.BINANCE_API_KEY
  await assert.rejects(
    planOrder({
      ...options,
      fixture: false,
      live: true,
      limit: '65000',
      venue: 'binance',
    }),
    /credentials/,
  )
  await assert.rejects(cancelOwned('42', { live: true }), /owned/)
})

test('only journaled IDs under the same credentials can be cancelled', async () => {
  const key = randomBytes(20).toString('hex')
  process.env.BINANCE_API_KEY = key
  process.env.BINANCE_API_SECRET = randomBytes(32).toString('hex')
  const live: OrderOptions = {
    ...options,
    fixture: false,
    live: true,
    venue: 'binance',
    limit: '65000',
  }
  const mock = nock(/https:.+/)
  mock
    .get(/\/api\/v3\/depth/)
    .twice()
    .reply(200, { bids: [[64000]], asks: [[64001]] })
  mock.post(/\/api\/v3\/order/).reply(200, { orderId: 42 })
  const placed = await planOrder(live)
  assert.ok(placed.live)
  const { ref } = placed
  const journal = join(home, '.spread-sparkline/orders.json')
  assert.equal(readFileSync(journal, 'utf8').includes(key), false)
  assert.equal((await cancelOwned(ref)).live, false)
  process.env.BINANCE_API_KEY = randomBytes(20).toString('hex')
  await assert.rejects(cancelOwned(ref, { live: true }), /owned/)
  process.env.BINANCE_API_KEY = key
  mock.delete(/\/api\/v3\/order/).reply(200, { orderId: 7 })
  await assert.rejects(cancelOwned(ref, { live: true }), /unconfirmed/)
  mock.delete(/\/api\/v3\/order/).reply(200, { orderId: 42 })
  assert.equal((await cancelOwned(ref, { live: true })).live, true)
  await assert.rejects(cancelOwned(ref), /owned/)
  mock.post(/\/api\/v3\/order/).reply(503, { error: key })
  await assert.rejects(planOrder(live), /Submission unconfirmed/)
  assert.equal(JSON.parse(readFileSync(journal, 'utf8'))[1].status, 'pending')
  assert.ok(mock.isDone())
})

test('pending orders count toward open, 24-hour and session limits', () => {
  const order = {
    symbol: options.symbol,
    side: options.side,
    venue: 'binance' as const,
    size: '0.1',
    price: '100',
  }
  const journal = join(home, '.spread-sparkline/orders.json')
  mkdirSync(join(home, '.spread-sparkline'), { recursive: true })
  writeFileSync(journal, '[]')
  const ids = Array.from({ length: 4 }, () => reserve(order, 1000, 'test'))
  assert.throws(() => reserve(order, 1000, 'test'), /Open order cap/)
  for (const ref of ids) finish(ref, 'pending', 'cancelled')
  const entries = JSON.parse(readFileSync(journal, 'utf8'))
  writeFileSync(
    journal,
    JSON.stringify([...entries, ...entries, ...entries, ...entries]),
  )
  assert.throws(() => reserve(order, 1000, 'test'), /24-hour cap/)
  writeFileSync(journal, JSON.stringify(entries))
  reserve(order, 2000, 'test')
  assert.throws(() => reserve(order, 2000, 'test'), /Session cap/)
})
