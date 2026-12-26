import { RestClient as Gate } from 'gateio-api'
import { SpotClient as Kucoin } from 'kucoin-api'
import { CBAdvancedTradeClient as Coinbase } from 'coinbase-api'
import { RestClient as Hyperliquid } from '@siebly/hyperliquid-api'
import { SpotClient as Kraken } from '@siebly/kraken-api'
import { SpotClient as Htx } from '@siebly/htx-api'
import { MainClient as Binance } from 'binance'
import { RestClientV5 as Bybit } from 'bybit-api'
import { RestClient as Okx } from 'okx-api'
import { RestClientV2 as Bitget } from 'bitget-api'
import { createHash } from 'node:crypto'
import { network, pairs } from './books.js'
import type { Venue } from './engine.js'

export interface Limit {
  venue: Venue
  symbol: string
  side: 'buy' | 'sell'
  size: string
  price: string
}

export function credentials(venue: Venue) {
  function read(suffix: string) {
    const value = process.env[venue.toUpperCase() + '_' + suffix]
    if (!value?.trim()) throw Error('Missing live credentials for ' + venue)
    return value
  }
  const apiKey = venue === 'hyperliquid' ? '' : read('API_KEY')
  const apiSecret =
    venue === 'hyperliquid' ? read('PRIVATE_KEY') : read('API_SECRET')
  const apiPass = ['bitget', 'kucoin', 'okx'].includes(venue)
    ? read('PASSPHRASE')
    : ''
  const account = venue === 'htx' ? read('ACCOUNT_ID') : ''
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([venue, apiKey || apiSecret, account]))
    .digest('hex')
  return { apiKey, apiSecret, apiPass, account, fingerprint }
}

function checked(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0)
    return String(value)
  if (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value))
    return value
  throw Error('No confirmed order ID')
}

function numericId(id: string) {
  const number = Number(id)
  if (!Number.isSafeInteger(number) || number <= 0 || String(number) !== id)
    throw Error('Order ID cannot be represented exactly')
  return number
}

// Only called after a journal reservation or an owned ID lookup.
export async function signed(
  limit: Limit,
  auth: ReturnType<typeof credentials>,
  cancelId?: string,
): Promise<string> {
  const { venue, symbol, side, price, size } = limit
  const { apiKey, apiSecret, apiPass, account } = auth
  const keys = { apiKey, apiSecret }
  const { dash, compact, lower, underscore, pair } = pairs(symbol)
  const upper = side === 'buy' ? 'BUY' : 'SELL'
  const id = cancelId === undefined ? undefined : checked(cancelId)
  switch (venue) {
    case 'gateio': {
      const client = new Gate(keys, network)
      const result = id
        ? await client.cancelSpotOrder({
            order_id: id,
            currency_pair: underscore,
          })
        : await client.submitSpotOrder({
            currency_pair: underscore,
            type: 'limit',
            account: 'spot',
            side,
            price,
            amount: size,
          })
      return checked(result.id)
    }
    case 'kucoin': {
      const client = new Kucoin({ ...keys, apiPassphrase: apiPass }, network)
      const result = id
        ? await client.cancelHFOrder({ orderId: id, symbol: dash })
        : await client.submitHFOrder({
            symbol: dash,
            type: 'limit',
            side,
            price,
            size,
          })
      return checked(result.data.orderId)
    }
    case 'coinbase': {
      const client = new Coinbase(keys, network)
      if (id) {
        const { results } = await client.cancelOrders({ order_ids: [id] })
        return checked(results[0].success && results[0].order_id)
      }
      const result = await client.submitOrder({
        product_id: dash,
        side: upper,
        order_configuration: {
          limit_limit_gtc: {
            base_size: size,
            limit_price: price,
            post_only: false,
          },
        },
      })
      return checked(result.success && result.success_response?.order_id)
    }
    case 'hyperliquid': {
      const client = new Hyperliquid({ privateKey: apiSecret }, network)
      const asset = await client.resolveAsset(symbol)
      if (asset.kind !== 'spot') throw Error('Spot only')
      const a = asset.assetId
      if (id) {
        const result = await client.cancelOrders({
          cancels: [{ a, o: numericId(id) }],
        })
        return checked(
          result.status === 'ok' &&
            result.response.data.statuses[0] === 'success' &&
            id,
        )
      }
      const result = await client.submitOrder({
        orders: [
          {
            a,
            b: side === 'buy',
            p: price,
            s: size,
            r: false,
            t: { limit: { tif: 'Gtc' } },
          },
        ],
      })
      if (result.status !== 'ok') throw Error('Order rejected')
      const status = result.response.data.statuses[0]
      return checked(
        'resting' in status
          ? status.resting.oid
          : 'filled' in status
            ? status.filled.oid
            : null,
      )
    }
    case 'kraken': {
      const client = new Kraken(keys, network)
      if (id)
        return checked(
          (await client.cancelOrder({ txid: id })).result.count === 1 && id,
        )
      return checked(
        (
          await client.submitOrder({
            pair,
            type: side,
            ordertype: 'limit',
            price,
            volume: size,
          })
        ).result.txid?.[0],
      )
    }
    case 'htx': {
      const client = new Htx(keys, network)
      const result = id
        ? await client.cancelOrderById({ orderId: id, symbol: lower })
        : await client.submitOrder({
            'account-id': account,
            symbol: lower,
            type: `${side}-limit`,
            price,
            amount: size,
          })
      return checked(result.data)
    }
    case 'binance': {
      const client = new Binance(
        { api_key: apiKey, api_secret: apiSecret },
        network,
      )
      const result = id
        ? await client.cancelOrder({ orderId: numericId(id), symbol: compact })
        : await client.submitNewOrder({
            symbol: compact,
            side: upper,
            type: 'LIMIT',
            timeInForce: 'GTC',
            quantity: size,
            price,
          })
      return checked(result.orderId)
    }
    case 'bybit': {
      const client = new Bybit({ key: apiKey, secret: apiSecret }, network)
      const result = id
        ? await client.cancelOrder({
            category: 'spot',
            symbol: compact,
            orderId: id,
          })
        : await client.submitOrder({
            category: 'spot',
            symbol: compact,
            side: side === 'buy' ? 'Buy' : 'Sell',
            orderType: 'Limit',
            qty: size,
            price,
          })
      return checked(result.retCode === 0 && result.result.orderId)
    }
    case 'okx': {
      const client = new Okx({ ...keys, apiPass }, network)
      const [result] = id
        ? await client.cancelOrder({ instId: dash, ordId: id })
        : await client.submitOrder({
            instId: dash,
            tdMode: 'cash',
            side,
            ordType: 'limit',
            px: price,
            sz: size,
          })
      return checked(result.sCode === '0' && result.ordId)
    }
    case 'bitget': {
      const client = new Bitget({ ...keys, apiPass }, network)
      const result = id
        ? await client.spotCancelOrder({ symbol: compact, orderId: id })
        : await client.spotSubmitOrder({
            symbol: compact,
            side,
            orderType: 'limit',
            force: 'gtc',
            price,
            size,
          })
      return checked(result.code === '00000' && result.data.orderId)
    }
  }
}
