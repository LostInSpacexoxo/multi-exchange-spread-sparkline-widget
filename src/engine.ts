export const venues = Object.freeze([
  'gateio',
  'kucoin',
  'coinbase',
  'hyperliquid',
  'kraken',
  'htx',
  'binance',
  'bybit',
  'okx',
  'bitget',
] as const)
export type Venue = (typeof venues)[number]
export interface Book {
  bid: number
  ask: number
}
export type QuoteSource = (venue: Venue, symbol: string) => Promise<Book>
export interface Row extends Book {
  venue: Venue
  rank: number
  spreadBps: number
  min: number
  median: number
  max: number
  history: number[]
  path: string
}
export interface Dispersion {
  bestBid: { venue: Venue; price: number }
  bestAsk: { venue: Venue; price: number }
  gapBps: number
  midRangeBps: number
}
export interface Snapshot {
  symbol: string
  timestamp: number
  rows: Row[]
  unavailable: Venue[]
  dispersion: Dispersion | null
  history: { timestamp: number; dispersion: Dispersion | null }[]
}

export function symbolsFrom(input: string) {
  const symbols = [
    ...new Set(input.split(',').map((s) => s.trim().toUpperCase())),
  ]
  if (
    symbols.length > 10 ||
    symbols.some(
      (s) =>
        !/^([A-Z0-9]{1,15})\/[A-Z0-9]{1,15}$/.test(s) ||
        s.split('/')[0] === s.split('/')[1],
    )
  )
    throw Error('Expected up to ten BASE/QUOTE symbols')
  return symbols
}

export function sparkline(values: number[]) {
  if (!values.length) return ''
  const low = Math.min(...values),
    high = Math.max(...values)
  return values
    .map((value, i) => {
      const x = (i * 100) / Math.max(1, values.length - 1)
      const y = high === low ? 12 : 23 - (22 * (value - low)) / (high - low)
      return (i ? 'L' : 'M') + Number(x.toFixed(2)) + ' ' + Number(y.toFixed(2))
    })
    .join('')
}

const bps = (low: number, high: number) =>
  ((high - low) / ((low + high) / 2)) * 10000

function dispersion(rows: Row[]): Dispersion | null {
  if (!rows.length) return null
  const bid = rows.reduce((a, b) => (a.bid >= b.bid ? a : b))
  const ask = rows.reduce((a, b) => (a.ask <= b.ask ? a : b))
  const mids = rows.map((r) => (r.ask + r.bid) / 2)
  return {
    bestBid: { venue: bid.venue, price: bid.bid },
    bestAsk: { venue: ask.venue, price: ask.ask },
    gapBps: bps(bid.bid, ask.ask),
    midRangeBps: bps(Math.min(...mids), Math.max(...mids)),
  }
}

export class SpreadEngine {
  private symbols: string[]
  private spreads = new Map<string, number[]>()
  private metrics = new Map<string, Snapshot['history']>()
  private pending?: Promise<Snapshot[]>
  constructor(
    symbols: string[],
    private source: QuoteSource,
    private size = 60,
    private timeoutMs = 9500,
  ) {
    this.symbols = symbolsFrom(symbols.join(','))
    if (!Number.isInteger(size) || size < 1 || size > 1000)
      throw Error('Invalid window')
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
      throw Error('Invalid timeout')
  }

  poll(): Promise<Snapshot[]> {
    return (this.pending ??= Promise.all(
      this.symbols.map((s) => this.sample(s)),
    ).finally(() => {
      this.pending = undefined
    }))
  }

  private async sample(symbol: string): Promise<Snapshot> {
    const timestamp = Date.now()
    const samples = await Promise.all(
      venues.map(async (venue) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          // A slow metadata lookup must not stall every other book.
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(Error('Book deadline exceeded')),
              this.timeoutMs,
            )
          })
          const { bid, ask } = await Promise.race([
            this.source(venue, symbol),
            deadline,
          ])
          if (!(bid > 0 && ask >= bid && Number.isFinite(bid + ask))) return
          const spreadBps = bps(bid, ask)
          const key = symbol + ':' + venue
          const history = [...(this.spreads.get(key) ?? []), spreadBps].slice(
            -this.size,
          )
          this.spreads.set(key, history)
          const sorted = history.toSorted((a, b) => a - b)
          const median =
            (sorted[Math.floor((sorted.length - 1) / 2)] +
              sorted[Math.floor(sorted.length / 2)]) /
            2
          return {
            venue,
            bid,
            ask,
            rank: 0,
            spreadBps,
            min: sorted[0],
            max: sorted.at(-1)!,
            median,
            history: [...history],
            path: sparkline(history),
          }
        } catch {
          return undefined
        } finally {
          clearTimeout(timer)
        }
      }),
    )
    const rows = samples
      .filter((r): r is Row => !!r)
      .sort((a, b) => a.spreadBps - b.spreadBps)
    rows.forEach((row, i) => (row.rank = i + 1))
    const unavailable = venues.filter((_, i) => !samples[i])
    const current = dispersion(rows)
    const history = [
      ...(this.metrics.get(symbol) ?? []),
      { timestamp, dispersion: current },
    ].slice(-this.size)
    this.metrics.set(symbol, history)
    return {
      symbol,
      timestamp,
      rows,
      unavailable,
      dispersion: current,
      history: structuredClone(history),
    }
  }
}
