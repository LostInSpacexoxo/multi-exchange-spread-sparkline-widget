import { test } from 'node:test'
import assert from 'node:assert/strict'
import nock from 'nock'
import { hyperInfo } from './mock.js'
import { publicBook, fixtureSource } from '../src/books.js'
import { venues, SpreadEngine } from '../src/engine.js'

test('all keyless SDKs read their public book shapes', async () => {
  const book = { bids: [['99', '2']], asks: [['101', '2']] }
  const responses = {
    gateio: book,
    kucoin: { code: '200000', data: book },
    coinbase: {
      pricebook: { bids: [{ price: '99' }], asks: [{ price: '101' }] },
    },
    kraken: { error: [], result: { XBTUSDT: book } },
    htx: { status: 'ok', tick: book },
    binance: book,
    bybit: { retCode: 0, result: { a: book.asks, b: book.bids } },
    okx: { code: '0', msg: '', data: [book] },
    bitget: { code: '00000', data: book },
  }
  nock(/https:.+/)
    .persist()
    .post('/info')
    .reply(200, (_, body) => hyperInfo(body))
  for (const venue of venues) {
    if (venue !== 'hyperliquid')
      nock(/https:.+/)
        .get(/.*/)
        .reply(function (path) {
          assert.equal(this.req.headers.authorization, undefined)
          if (venue === 'coinbase') assert.match(path, /market\/product_book/)
          return [200, responses[venue]]
        })
    assert.deepEqual(
      await publicBook(
        venue,
        venue === 'hyperliquid' ? 'UBTC/USDC' : 'BTC/USDT',
      ),
      { bid: 99, ask: 101 },
      venue,
    )
  }
  await assert.rejects(publicBook('hyperliquid', 'BTC/USDT'))
})
test('fixture polls are repeatable and isolated across symbols', async () => {
  const engine = new SpreadEngine(['BTC/USDT', 'ETH/USD'], fixtureSource())
  const [a, b] = await engine.poll()
  assert.equal(a.rows.length, 10)
  assert.ok(a.rows[0].bid > b.rows[0].ask)
  assert.deepEqual(
    (await new SpreadEngine(['BTC/USDT'], fixtureSource()).poll())[0].rows,
    a.rows,
  )
  assert.equal((await engine.poll())[0].rows[0].history.length, 2)
})
