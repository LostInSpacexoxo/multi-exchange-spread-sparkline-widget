import { publicBook } from '../src/books.js'
import { venues } from '../src/engine.js'

if (process.env.RUN_LIVE_TESTS !== '1') {
  console.error('Live public requests require RUN_LIVE_TESTS=1')
  process.exitCode = 1
} else {
  for (const venue of venues) {
    const symbol =
      venue === 'hyperliquid'
        ? 'UBTC/USDC'
        : venue === 'coinbase' || venue === 'kraken'
          ? 'BTC/USD'
          : 'BTC/USDT'
    try {
      const { bid, ask } = await publicBook(venue, symbol)
      if (!(bid > 0 && ask >= bid && Number.isFinite(ask))) throw Error()
      console.log('PASS', venue, symbol, bid, ask)
    } catch {
      console.error('FAIL', venue, symbol, 'no valid public BBO')
      process.exitCode = 1
    }
  }
}
