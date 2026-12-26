import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, generateKeyPairSync } from 'node:crypto'
import nock from 'nock'
import { hyperInfo } from './mock.js'
import { credentials, signed } from '../src/trading.js'
import { venues, type Venue } from '../src/engine.js'

const responses: Record<Venue, unknown> = {
  gateio: { id: '42' },
  kucoin: { code: '200000', data: { orderId: '42' } },
  coinbase: {
    success: true,
    success_response: { order_id: '42' },
    results: [{ success: true, order_id: '42' }],
  },
  hyperliquid: null,
  kraken: { error: [], result: { txid: ['42'], count: 1 } },
  htx: { status: 'ok', data: '42' },
  binance: { orderId: 42 },
  bybit: { retCode: 0, result: { orderId: '42' } },
  okx: { code: '0', msg: '', data: [{ sCode: '0', ordId: '42' }] },
  bitget: { code: '00000', data: { orderId: '42' } },
}
const random = () => randomBytes(32).toString('base64')
const signatureHeaders: Partial<Record<Venue, string>> = {
  gateio: 'sign',
  kucoin: 'kc-api-sign',
  coinbase: 'authorization',
  kraken: 'api-sign',
  bybit: 'x-bapi-sign',
  okx: 'ok-access-sign',
  bitget: 'access-sign',
}
for (const venue of venues)
  test(
    venue +
      ' signs and preserves SDK attribution, including on the approved builder path',
    async () => {
      const prefix = venue.toUpperCase()
      process.env[prefix + '_API_KEY'] = random()
      process.env[prefix + '_API_SECRET'] =
        venue === 'coinbase'
          ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
              .privateKey.export({ format: 'pem', type: 'sec1' })
              .toString()
          : random()
      process.env[prefix + '_PRIVATE_KEY'] =
        '0x' + randomBytes(32).toString('hex')
      process.env[prefix + '_PASSPHRASE'] = random()
      process.env[prefix + '_ACCOUNT_ID'] = '42'
      const auth = credentials(venue)
      const order = {
        venue,
        symbol: venue === 'hyperliquid' ? 'UBTC/USDC' : 'BTC/USDT',
        side: 'buy' as const,
        size: '0.1',
        price: '100',
      }
      const requests: {
        headers: Record<string, string>
        path: string
        body: Record<string, unknown>
      }[] = []
      function intercept(
        this: nock.ReplyFnContext,
        path: string,
        raw: unknown,
      ) {
        const headers = this.req.headers as Record<string, string>
        const body =
          typeof raw === 'string'
            ? Object.fromEntries(new URLSearchParams(raw))
            : (raw as Record<string, unknown>)
        if (path === '/info') return hyperInfo(raw)
        requests.push({ headers, path, body })
        if (venue !== 'hyperliquid') return responses[venue]
        const action = body.action as { type: string }
        const statuses =
          action.type === 'order' ? [{ resting: { oid: 42 } }] : ['success']
        return {
          status: 'ok',
          response: { type: action.type, data: { statuses } },
        }
      }
      for (const method of ['POST', 'DELETE'])
        nock(/https:.+/)
          .persist()
          .intercept(/.*/, method)
          .reply(200, intercept)
      try {
        assert.equal(await signed(order, auth), '42')
        assert.equal(await signed(order, auth, '42'), '42')
      } catch {
        // Avoid printing SDK exceptions containing request material.
        throw Error(
          venue +
            ' failed after ' +
            requests.length +
            ' signed calls: ' +
            'SDK response',
        )
      } finally {
        nock.cleanAll()
      }
      assert.ok(requests.length >= 2)
      for (const { headers, path, body } of requests) {
        const key = signatureHeaders[venue]
        if (key) assert.ok(headers[key])
        if (venue === 'htx' || venue === 'binance')
          assert.ok(/signature=/i.test(path) || body.signature)
        if (venue === 'hyperliquid') assert.ok(body.signature)
      }
      const { headers, body, path } = requests[0]
      switch (venue) {
        case 'gateio':
          assert.equal(headers['x-gate-channel-id'], 'gateapinode')
          break
        case 'kucoin':
          assert.equal(headers['kc-api-partner'], 'NODESDK')
          assert.ok(headers['kc-api-partner-sign'])
          break
        case 'coinbase':
          assert.match(String(body.client_order_id), /^cbnode/)
          assert.match(headers['user-agent'], /^cbnode\//)
          break
        case 'kraken':
          assert.equal(body.broker, 'AA56 N84G TOOP ELJQ')
          break
        case 'htx':
          assert.equal(body.channel_code, 'AA8568bd0c')
          break
        case 'binance':
          assert.match(
            String(
              body.newClientOrderId ??
                new URL(path, 'https://localhost').searchParams.get(
                  'newClientOrderId',
                ),
            ),
            /^x-C5MUFJUJ/,
          )
          break
        case 'bybit':
          assert.equal(headers['x-referer'], 'bybitapinode')
          break
        case 'okx':
          assert.equal(body.tag, '159881cb7207BCDE')
          break
        case 'bitget':
          assert.equal(headers['x-channel-api-code'], 'hbnni')
          break
        case 'hyperliquid': {
          const actions = requests.map(
            (r) =>
              r.body.action as { type: string; code: string; builder: unknown },
          )
          assert.equal(
            actions.find((a) => a.type === 'setReferrer')?.code,
            'SIEBLY',
          )
          assert.deepEqual(actions.find((a) => a.type === 'order')?.builder, {
            b: '0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2',
            f: 100,
          })
          assert.ok(actions.some((a) => a.type === 'cancel'))
        }
      }
    },
  )

test('a numeric cancel ID must round-trip exactly before a request can be sent', async () => {
  process.env.BINANCE_API_KEY = random()
  process.env.BINANCE_API_SECRET = random()
  const auth = credentials('binance')
  for (const id of ['9007199254740993', '003', '1e3', '0']) {
    await assert.rejects(
      signed(
        {
          venue: 'binance',
          symbol: 'BTC/USDT',
          side: 'buy',
          price: '10',
          size: '1',
        },
        auth,
        id,
      ),
      /represented exactly/,
    )
  }
})
