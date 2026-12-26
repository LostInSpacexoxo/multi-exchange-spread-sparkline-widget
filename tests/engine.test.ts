import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SpreadEngine, sparkline, symbolsFrom, venues } from '../src/engine.js'

test('ranks valid books, including ties, preserving signed crossed BBO and median history', async () => {
  let gap = 2
  const engine = new SpreadEngine(
    ['BTC/USDT'],
    async (venue) => {
      if (venue === 'binance') return { bid: 100 - gap / 2, ask: 100 + gap / 2 }
      if (venue === 'okx' || venue === 'gateio')
        return { bid: 101.5, ask: 102.5 }
      if (venue === 'kraken') return { bid: 101, ask: 99 }
      throw Error('private details')
    },
    3,
  )
  const [first] = await engine.poll()
  assert.deepEqual(
    first.rows.map((r) => [r.venue, r.rank]),
    [
      ['gateio', 1],
      ['okx', 2],
      ['binance', 3],
    ],
  )
  assert.equal(first.unavailable.length, venues.length - 3)
  assert.equal(JSON.stringify(first).includes('private details'), false)
  assert.equal(first.dispersion?.bestBid.price, 101.5)
  assert.equal(first.dispersion?.bestAsk.price, 101)
  assert.ok(first.dispersion!.gapBps < 0)
  assert.equal(first.dispersion?.midRangeBps, (2 / 101) * 10000)
  gap = 6
  assert.equal((await engine.poll())[0].rows[2].median, 400)
  gap = 4
  await engine.poll()
  gap = 8
  const [last] = await engine.poll()
  const { min, median, max, history } = last.rows[2]
  assert.deepEqual(
    { min, median, max, history },
    { min: 400, median: 600, max: 800, history: [600, 400, 800] },
  )
  assert.equal(last.history.length, 3)
})
test('unavailable, nonfinite and empty books never persist as current', async () => {
  let bid = 1
  const engine = new SpreadEngine(['BTC/USD', 'ETH/USD'], async () => ({
    bid,
    ask: 2,
  }))
  await engine.poll()
  for (bid of [NaN, 0, -1, Infinity]) {
    const [snapshot] = await engine.poll()
    assert.equal(snapshot.dispersion, null)
    assert.deepEqual(snapshot.rows, [])
  }
})
test('normalizes symbols and draws flat, empty and variable paths', () => {
  assert.deepEqual(symbolsFrom('btc/usdt, ETH/USD,btc/usdt'), [
    'BTC/USDT',
    'ETH/USD',
  ])
  for (const s of ['BTC', '../../x', '', 'BTC/USDT,'])
    assert.throws(() => symbolsFrom(s))
  assert.equal(sparkline([]), '')
  assert.equal(sparkline([4, 4]), 'M0 12L100 12')
  assert.equal(sparkline([1, 3, 2]), 'M0 23L50 1L100 12')
})

test('overlapping polls share work and one hanging venue cannot block the rest', async () => {
  let calls = 0
  const engine = new SpreadEngine(
    ['BTC/USD'],
    async (venue) => {
      calls++
      if (venue === 'kucoin') return new Promise<never>(() => {})
      return { bid: 1, ask: 1 }
    },
    60,
    20,
  )
  const [a, b] = await Promise.all([engine.poll(), engine.poll()])
  assert.equal(calls, 10)
  assert.deepEqual(a, b)
  assert.deepEqual(a[0].unavailable, ['kucoin'])
  assert.equal(a[0].rows[0].spreadBps, 0)
  assert.equal(a[0].rows.length, 9)
})
