# multi-exchange-spread-sparkline-widget

```sh
npm install multi-exchange-spread-sparkline-widget
npx multi-exchange-spread-sparkline-widget serve --fixture --symbols BTC/USDT,ETH/USDT,SOL/USDT
```

Open [the local demo](http://127.0.0.1:8787). Requires Node.js 22.13+ and a modern browser. The demo shows ranked spot spreads, price dispersion and rolling SVG sparklines. Remove `--fixture` for keyless public polling.

> **Hyperliquid referral and 0.1% builder fee**
>
> On trading actions the SDK attempts to set the SIEBLY referral. It includes the Siebly builder with a **0.1%** fee after confirming approval. A main-wallet signer may automatically approve the fee in the background. API wallets cannot approve it. Review the [SDK's referral and builder details](https://github.com/sieblyio/hyperliquid-api#referral--builder-codes-4-fee-discount) before using live mode. Public reads and previews require no signer.

To install from GitHub with npm and Git instead, allow the TypeScript build to run during installation.

```sh
npm install github:LostInSpacexoxo/multi-exchange-spread-sparkline-widget
npx multi-exchange-spread-sparkline-widget --help
```

## Public data

```sh
npx multi-exchange-spread-sparkline-widget snapshot --fixture --symbols BTC/USDT,ETH/USDT
npx multi-exchange-spread-sparkline-widget snapshot --symbols BTC/USDT,BTC/USD,UBTC/USDC
npx multi-exchange-spread-sparkline-widget serve --symbols BTC/USDT,ETH/USDT,SOL/USDT --port 8787
```

The CLI defaults to BTC/USDT and accepts up to ten comma-separated pairs. Each snapshot contains a `fixture` flag and a `snapshots` array. The server binds to 127.0.0.1 and exposes `GET /api/snapshot`, the demo and two browser bundles. It polls on demand, shares concurrent requests and caches responses for three seconds. Each venue has a 9.5 second deadline per sample. Cross-origin reads are allowed. There are no trading routes, credential forms or telemetry.

- Each current spread is `10,000 × (ask − bid) / midpoint` in basis points. The rank starts at 1 for the tightest spread. Exact ties follow the SDK table below.
- The BBO gap compares the lowest ask with the highest bid using the same formula. A negative gap indicates crossed quotes. Mid range compares the highest and lowest venue midpoints relative to their average. The readings are asynchronous and exclude fees and available size.
- Rows retain the last 60 valid observations by default. Each path uses its own vertical scale. The dispersion history retains one reading per poll, including nulls. A single CLI snapshot starts fresh. The fixture server seeds 39 synthetic observations before its first sample.
- Missing, invalid and failed books appear under `unavailable`. They cannot win a rank. A CLI snapshot with no valid quotes for any requested pair returns a nonzero status and still prints JSON.
- Pair coverage varies. For example, try UBTC/USDC on Hyperliquid, BTC/USD on Coinbase and Kraken, and BTC/USDT on Binance. The engine keeps these separate. Synthetic fixture books illustrate all ten venues and do not imply a listing.

## Embed

With the proxy running, add a declarative mount to an HTML page.

```html
<div data-siebly-spread-sparkline-widget data-symbol="BTC/USDT"></div>
<script src="http://127.0.0.1:8787/widget.js"></script>
```

Or mount explicitly after loading the script.

```html
<div id="spreads"></div>
<script src="http://127.0.0.1:8787/widget.js"></script>
<script>
  const widget = window.SieblySpreadSparklineWidget.mount('#spreads', {
    endpoint: 'http://127.0.0.1:8787/api/snapshot',
    symbol: 'BTC/USDT',
    intervalMs: 5000
  })
  // Call widget.destroy() to stop polling and remove the view.
</script>
```

The browser ESM entry exports `mount` and `autoMount`. Import it from `multi-exchange-spread-sparkline-widget/widget` in a bundler or from `http://127.0.0.1:8787/widget.mjs` in a module script. The default polling interval is five seconds. Set `data-endpoint` or `endpoint` if serving JSON separately. Choose a symbol configured on the server.

```html
<iframe title="Spot spreads" width="100%" height="800"
  src="http://127.0.0.1:8787/?embed&amp;symbol=BTC%2FUSDT"></iframe>
```

The iframe hides the page heading. After building locally, you can also open `demo/index.html` with the proxy running on port 8787. Loopback URLs refer to each viewer's machine. For a shared embed, use your own HTTPS origin for the static assets and public snapshot endpoint.

## Typed Node ESM

```js
import {
  SpreadEngine, publicBook, fixtureSource, planOrder
} from 'multi-exchange-spread-sparkline-widget'

const engine = new SpreadEngine(['BTC/USDT'], fixtureSource(), 60)
await engine.poll()
const [market] = await engine.poll()
console.log(market.rows[0], market.dispersion)

const preview = await planOrder({
  symbol: 'BTC/USDT', side: 'buy', size: '0.0001', fixture: true
})
console.log(preview)
```

Pass `publicBook` in place of `fixtureSource()` for SDK reads. Reuse the engine between polls to retain history. You can also inject a typed `QuoteSource` into the engine. Live order routing always fetches its own public books.

## Limit orders and owned cancellation

```sh
npx multi-exchange-spread-sparkline-widget plan-order --fixture --symbol BTC/USDT --side buy --size 0.0001
```

**Fixture output** from the command above

```json
{
  "symbol": "BTC/USDT",
  "venue": "htx",
  "side": "buy",
  "size": "0.0001",
  "price": "65003.7136",
  "notionalCapUsed": 6.51,
  "fixture": true,
  "live": false
}
```

For a public preview omit `--fixture`. The template uses the lowest current ask for a buy or the highest bid for a sell. Size is in base units. Check venue tick size, lot size and minimum order value. Limit orders can execute immediately. Prices and sizes are positive decimals with up to 12 fractional digits.

**Live placement** requires `--live`, `--venue` matching the winning venue, a `--limit` ceiling for buys or floor for sells, and environment credentials. Fixtures cannot trade. In Node pass `live: true`, `venue` and a decimal string `limit` to `planOrder`. The submission uses the observed price within your bound. It rejects a sample older than ten seconds. An acknowledged order returns a local `ref` and an exchange `id`.

Preview cancellation using the local reference returned by placement.

```sh
npx multi-exchange-spread-sparkline-widget cancel-owned --ref "$ORDER_REF"
```

Add `--live` to submit the cancellation, or call `cancelOwned(ref, { live: true })` from Node. The SDK receives only an open order ID saved for the matching credential fingerprint. The CLI never accepts raw exchange IDs for cancellation.

**Limits and recovery.** Only USD, USDC and USDT quotes are eligible. Limits use nominal quote units, summed across venues and rounded up to cents. Caps are 25 per order, 75 per process session, 150 per rolling 24 hours and four open or pending orders. The CLI starts a new process per invocation. The daily and open limits share `~/.spread-sparkline/orders.json` across invocations. These are local limits and do not track other machines or external orders.

A reservation is written before submission. Acknowledged cancellations release the open slot but retain the notional charge. Failed or ambiguous submissions stay reserved. The journal does not poll for fills. After a crash, error or external fill, reconcile the journal against the venue before retrying. With all writers stopped, back up the journal and mark only verified terminal entries as `cancelled` to release their slots. Keep timestamps and amounts intact. Remove a stale `lock` directory only after reconciling. Protect the journal and use a single trusted home directory.

## SDKs and environment

The Siebly SDKs are easy to use because they provide typed market and order methods, handle signing and include reconnect logic in their WebSocket clients. This widget uses REST polling. The order adapters leave the SDKs' broker, referral and builder handling intact.

For live actions only, use the uppercase venue name from the first column with `_API_KEY` and `_API_SECRET` (for example `BINANCE_API_KEY` and `BINANCE_API_SECRET`). Hyperliquid uses only the private key variable below. Keep all credentials in the Node environment.

| Venue | npm | GitHub | Additional requirements |
| --- | --- | --- | --- |
| gateio | [gateio-api](https://www.npmjs.com/package/gateio-api) | [gateio-api](https://github.com/sieblyio/gateio-api) | — |
| kucoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [kucoin-api](https://github.com/sieblyio/kucoin-api) | `KUCOIN_PASSPHRASE` |
| coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [coinbase-api](https://github.com/sieblyio/coinbase-api) | CDP key name and PEM private key |
| hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | `HYPERLIQUID_PRIVATE_KEY` only |
| kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [kraken-api](https://github.com/sieblyio/kraken-api) | Base64 secret |
| htx | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [htx-api](https://github.com/sieblyio/htx-api) | `HTX_ACCOUNT_ID` |
| binance | [binance](https://www.npmjs.com/package/binance) | [binance](https://github.com/sieblyio/binance) | — |
| bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) | [bybit-api](https://github.com/sieblyio/bybit-api) | — |
| okx | [okx-api](https://www.npmjs.com/package/okx-api) | [okx-api](https://github.com/sieblyio/okx-api) | `OKX_PASSPHRASE` |
| bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) | [bitget-api](https://github.com/sieblyio/bitget-api) | `BITGET_PASSPHRASE` |

## Development

```sh
npm ci
npm run typecheck
npm run build
npm run lint
npm test
npm run verify:package
```

Use Node 24.15+ for development with jsdom. The offline suite mocks signed requests with ephemeral test credentials. Package verification requires tar and npm registry access. It checks the archive contents, installs into a temporary directory, runs the CLI and checks ESM and TypeScript consumers.

`npm run test:live` exits nonzero without opt-in. `RUN_LIVE_TESTS=1 npm run test:live` contacts all ten public markets, prints one PASS or FAIL per SDK and exits nonzero on any failure. It never submits orders.

[MIT license](LICENSE)
