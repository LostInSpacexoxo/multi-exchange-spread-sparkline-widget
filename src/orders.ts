import { SpreadEngine, symbolsFrom, type Venue } from './engine.js'
import { fixtureSource, publicBook } from './books.js'
import { credentials, signed, type Limit } from './trading.js'
import { caps, finish, owned, reserve } from './journal.js'

export const notice =
  'Hyperliquid SDK attempts SIEBLY referral and applies a 0.1% builder fee when approved. A main wallet may auto-approve the fee.'

export interface OrderOptions {
  symbol: string
  side: 'buy' | 'sell'
  size: string
  fixture?: boolean
  live?: boolean
  venue?: Venue
  limit?: string
}

// Exact fixed-point multiplication. Round up to cents for accumulated limits.
function units(value: string) {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,12})?$/.test(value))
    throw Error('Expected positive decimal with at most 12 decimal places')
  const [whole, fraction = ''] = value.split('.')
  const scaled = BigInt(whole + fraction.padEnd(12, '0'))
  if (!scaled) throw Error('Expected positive decimal')
  return scaled
}

export async function planOrder({
  symbol: input,
  side,
  size,
  fixture = false,
  live = false,
  venue,
  limit,
}: OrderOptions) {
  const symbols = symbolsFrom(input)
  const symbol = symbols[0]
  if (
    symbols.length !== 1 ||
    !['USD', 'USDC', 'USDT'].includes(symbol.split('/')[1]) ||
    (side !== 'buy' && side !== 'sell')
  )
    throw Error('Expected one USD, USDC or USDT pair and buy or sell')
  const amount = units(size)
  const bound = limit === undefined ? undefined : units(limit)
  if (live === true) {
    if (fixture || !venue || !bound)
      throw Error('Live requires a venue and limit, without fixtures')
    credentials(venue)
  }
  const [snapshot] = await new SpreadEngine(
    symbols,
    fixture ? fixtureSource() : publicBook,
  ).poll()
  if (!snapshot.dispersion) throw Error('No current quotes')
  const best =
    side === 'buy' ? snapshot.dispersion.bestAsk : snapshot.dispersion.bestBid
  if (venue !== undefined && best.venue !== venue)
    throw Error('Best venue changed')
  const price = String(best.price)
  const px = units(price)
  if (bound && (side === 'buy' ? px > bound : px < bound))
    throw Error('Outside price limit')
  const cents = Number((amount * px + 10n ** 22n - 1n) / 10n ** 22n)
  if (cents > caps.order * 100) throw Error('Order cap exceeded')
  const order: Limit = { symbol, venue: best.venue, side, size, price }
  const preview = { ...order, notionalCapUsed: cents / 100, fixture }
  if (live !== true) return { ...preview, live: false as const }
  if (Date.now() - snapshot.timestamp > 10000) throw Error('Stale quotes')
  const auth = credentials(order.venue)
  const ref = reserve(order, cents, auth.fingerprint)
  try {
    const id = await signed(order, auth)
    finish(ref, 'pending', 'open', id)
    return { ...preview, live: true as const, ref, id }
  } catch {
    throw Error(
      'Submission unconfirmed. Reconcile reservation ' +
        ref +
        ' before retrying',
    )
  }
}

export async function cancelOwned(
  ref: string,
  { live = false }: { live?: boolean } = {},
) {
  const { venue, symbol, id } = owned(ref)
  const preview = { venue, symbol, id, ref }
  if (live !== true) return { ...preview, live: false }
  const auth = credentials(venue)
  const entry = owned(ref, auth.fingerprint)
  try {
    if ((await signed(entry, auth, entry.id)) !== entry.id) throw Error()
    finish(ref, 'cancelling', 'cancelled')
    return { ...preview, live: true }
  } catch {
    finish(ref, 'cancelling', 'open')
    throw Error('Cancellation unconfirmed. Check venue before retrying')
  }
}
