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
import { venues, type QuoteSource } from './engine.js'

export const network = { timeout: 8000, maxRedirects: 0 }
const gate = new Gate({}, network)
const kucoin = new Kucoin({}, network)
const coinbase = new Coinbase({}, network)
const hyperliquid = new Hyperliquid({}, network)
const kraken = new Kraken({}, network)
const htx = new Htx({}, network)
const binance = new Binance({}, network)
const bybit = new Bybit({}, network)
const okx = new Okx({}, network)
const bitget = new Bitget({}, network)

function top({ bids, asks }: { bids: unknown[][]; asks: unknown[][] }) {
  return { bid: Number(bids[0][0]), ask: Number(asks[0][0]) }
}

export function pairs(symbol: string) {
  const compact = symbol.replace('/', '')
  return {
    compact,
    dash: symbol.replace('/', '-'),
    underscore: symbol.replace('/', '_'),
    lower: compact.toLowerCase(),
    pair: symbol.replace(/^BTC\//, 'XBT/').replace('/', ''),
  }
}

export const publicBook: QuoteSource = async (venue, symbol) => {
  const { compact, dash, underscore, lower, pair } = pairs(symbol)
  switch (venue) {
    case 'gateio':
      return top(
        await gate.getSpotOrderBook({ currency_pair: underscore, limit: 5 }),
      )
    case 'kucoin':
      return top((await kucoin.getOrderBookLevel20({ symbol: dash })).data)
    case 'coinbase': {
      const { pricebook } = await coinbase.getPublicProductBook({
        product_id: dash,
        limit: 1,
      })
      return {
        bid: Number(pricebook.bids[0].price),
        ask: Number(pricebook.asks[0].price),
      }
    }
    case 'hyperliquid': {
      const { levels } = await hyperliquid.getOrderBook({ coin: symbol })
      return { bid: Number(levels[0][0].px), ask: Number(levels[1][0].px) }
    }
    case 'kraken':
      return top(
        Object.values(
          (await kraken.getOrderBook({ pair, count: 1 })).result,
        )[0],
      )
    case 'htx':
      return top(
        (await htx.getMarketDepth({ symbol: lower, type: 'step0', depth: 5 }))
          .tick,
      )
    case 'binance':
      return top(await binance.getOrderBook({ symbol: compact, limit: 5 }))
    case 'bybit': {
      const { result } = await bybit.getOrderbook({
        category: 'spot',
        symbol: compact,
        limit: 1,
      })
      return top({ bids: result.b, asks: result.a })
    }
    case 'okx':
      return top((await okx.getOrderBook({ instId: dash, sz: '1' }))[0])
    case 'bitget':
      return top(
        (
          await bitget.getSpotOrderBookDepth({
            symbol: compact,
            type: 'step0',
            limit: '5',
          })
        ).data,
      )
  }
}

export function fixtureSource(): QuoteSource {
  const ticks = new Map<string, number>()
  return async (venue, symbol) => {
    const i = venues.indexOf(venue)
    const key = venue + symbol
    const t = ticks.get(key) ?? 0
    ticks.set(key, t + 1)
    const base =
      ({ BTC: 65000, ETH: 3200, SOL: 150 } as Record<string, number>)[
        symbol.split('/')[0]
      ] ?? 100
    const mid = base * (1 + 0.00006 * Math.sin(i + t / 3))
    const half =
      (base *
        (1 + i / 3 + 0.65 * Math.sin(i + t * 0.8) + 0.25 * Math.cos(i * t))) /
      20000
    return { bid: +(mid - half).toFixed(4), ask: +(mid + half).toFixed(4) }
  }
}
