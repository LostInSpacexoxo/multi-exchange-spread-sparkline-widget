#!/usr/bin/env node
import { parseArgs } from 'node:util'
import {
  cancelOwned,
  createProxy,
  fixtureSource,
  notice,
  planOrder,
  publicBook,
  SpreadEngine,
  symbolsFrom,
  venues,
  type Venue,
} from './index.js'

const help = `multi-exchange-spread-sparkline-widget 0.1.0

  snapshot [--symbols BTC/USDT,ETH/USDT] [--fixture]
  serve [--port 8787] [--symbols BTC/USDT,ETH/USDT] [--fixture]
  plan-order --symbol BTC/USDT --side buy|sell --size BASE_AMOUNT [--fixture]
             [--venue NAME --limit PRICE --live]
  cancel-owned --ref JOURNAL_REFERENCE [--live]

Market data defaults to keyless public spot books for BTC/USDT.
Orders and cancellations default to preview. Live orders require a matching
best venue, a price bound and environment credentials. Fixtures cannot trade.
${notice}`

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (
    !command ||
    command === '--help' ||
    command === '-h' ||
    args.includes('--help')
  )
    return console.log(help)
  const flags: Record<string, string[]> = {
    snapshot: ['symbols', 'fixture'],
    serve: ['symbols', 'fixture', 'port'],
    'plan-order': [
      'symbol',
      'side',
      'size',
      'fixture',
      'live',
      'venue',
      'limit',
    ],
    'cancel-owned': ['ref', 'live'],
  }
  if (!Object.hasOwn(flags, command)) throw Error('Unknown command. See --help')
  const { values: v } = parseArgs({
    args,
    options: {
      fixture: { type: 'boolean' },
      live: { type: 'boolean' },
      symbols: { type: 'string' },
      symbol: { type: 'string' },
      port: { type: 'string' },
      side: { type: 'string' },
      size: { type: 'string' },
      limit: { type: 'string' },
      venue: { type: 'string' },
      ref: { type: 'string' },
    },
  })
  if (Object.keys(v).some((k) => !flags[command].includes(k)))
    throw Error('Invalid options. See --help')
  const { fixture = false, live = false } = v
  const symbols = symbolsFrom(v.symbols ?? 'BTC/USDT')
  if (live) console.error('LIVE ACTION. ' + notice)
  switch (command) {
    case 'serve': {
      const port = Number(v.port ?? 8787)
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw Error('Invalid port')
      const server = createProxy({ symbols, fixture })
      server.on('error', () => {
        console.error('Cannot start local server')
        process.exitCode = 1
      })
      server.listen(port, '127.0.0.1', () =>
        console.log(
          (fixture ? 'Fixture' : 'Public') +
            ' widget at http://127.0.0.1:' +
            port,
        ),
      )
      break
    }
    case 'snapshot': {
      const snapshots = await new SpreadEngine(
        symbols,
        fixture ? fixtureSource() : publicBook,
      ).poll()
      console.log(JSON.stringify({ fixture, snapshots }, null, 2))
      if (snapshots.some((s) => !s.rows.length)) process.exitCode = 1
      break
    }
    case 'plan-order': {
      const { symbol, side, size, venue, limit } = v
      if (
        !symbol ||
        !size ||
        (side !== 'buy' && side !== 'sell') ||
        (venue !== undefined && !venues.includes(venue as Venue))
      )
        throw Error('Invalid order. See --help')
      console.log(
        JSON.stringify(
          await planOrder({
            symbol,
            side,
            size,
            venue: venue as Venue | undefined,
            fixture,
            live,
            limit,
          }),
          null,
          2,
        ),
      )
      break
    }
    case 'cancel-owned':
      if (!v.ref) throw Error('Missing --ref')
      console.log(JSON.stringify(await cancelOwned(v.ref, { live }), null, 2))
  }
}

main().catch((e) => {
  console.error(
    e instanceof Error && !('code' in e)
      ? e.message
      : 'Command failed. Check options and journal access. See --help',
  )
  process.exitCode = 1
})
