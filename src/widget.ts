import type { Snapshot, Venue } from './engine.js'

export interface WidgetOptions {
  endpoint?: string
  symbol?: string
  intervalMs?: number
}
export interface Widget {
  destroy(): void
}
declare global {
  interface Window {
    SieblySpreadSparklineWidget: {
      mount: typeof mount
      autoMount: typeof autoMount
    }
  }
}

const names: Record<Venue, string> = {
  gateio: 'Gate.io',
  kucoin: 'KuCoin',
  coinbase: 'Coinbase',
  hyperliquid: 'Hyperliquid',
  kraken: 'Kraken',
  htx: 'HTX',
  binance: 'Binance',
  bybit: 'Bybit',
  okx: 'OKX',
  bitget: 'Bitget',
}
const prices = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 10,
})
const mounts = new WeakMap<HTMLElement, Widget>()
const script =
  typeof document === 'undefined'
    ? null
    : (document.currentScript as HTMLScriptElement | null)
const defaultEndpoint = script?.src?.startsWith('http')
  ? new URL('/api/snapshot', script.src).href
  : '/api/snapshot'

const template = `
<style>
:host{display:block;color-scheme:dark;container-type:inline-size}
section{--line:#283548;--soft:#a4b4cb;--green:#61dfbd;background:#131d2d;border:1px solid var(--line);border-radius:16px;overflow:hidden;color:#eff4ff;font:14px/1.5 system-ui,sans-serif;font-variant-numeric:tabular-nums}
header,footer,.metrics{display:flex;align-items:center;gap:14px;padding:18px 22px}
header{border-bottom:1px solid var(--line)}
select,button{background:#1b293e;border:1px solid #394962;border-radius:8px;color:inherit;cursor:pointer;font:inherit;padding:6px 10px}
select{font-weight:650;font-size:16px}
button{font-size:12px}
button:hover,select:hover{border-color:var(--green)}
.status{margin-left:auto;color:var(--green);font-size:12px;font-weight:600}
.status[data-muted]{color:#ffcb85}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);padding-block:22px}
small,footer,th{font-size:12px;color:var(--soft);font-weight:500}
strong{font-size:clamp(16px,2.4cqw,24px);display:block;font-weight:600;letter-spacing:-.03em;overflow-wrap:anywhere}
.metrics div:first-child strong{color:var(--green)}
.metrics div:nth-child(2) strong{color:#ffa48f}
table{width:100%;border-spacing:0;font:inherit;text-align:right}
th,td{padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
th{background:#192639;border-top:1px solid var(--line)}
tr>:first-child{text-align:left;padding-left:22px}
tr>:last-child{padding-right:22px}
td:first-child{font-weight:550}
b{display:inline-block;text-align:center;border-radius:6px;min-width:24px;line-height:24px;background:#243249;color:#bccbe1;font-size:12px;margin-right:10px}
tbody tr:first-child b{background:var(--green);color:#103637}
tbody tr:first-child td:nth-child(4){color:var(--green)}
tbody tr:hover{background:#192639}
svg{width:clamp(60px,13cqw,150px);height:26px;vertical-align:middle;stroke:var(--green);fill:none}
footer{justify-content:space-between;flex-wrap:wrap;padding-block:14px}
.message{padding:16px 22px;color:var(--soft)}
.scroll{overflow-x:auto}
@container(max-width:850px){tr>:nth-child(2),tr>:nth-child(3){display:none}}
@container(max-width:620px){
 .metrics{grid-template-columns:repeat(2,1fr)}
 header,footer,.metrics{padding:12px;gap:10px}
 select{font-size:14px;padding:6px}
 td,th{padding:8px 5px}
 tr>:last-child{display:none}
 tr>:first-child{padding-left:12px}
 tr>:nth-child(5){padding-right:12px}
 b{margin-right:5px}
 table{font-size:13px}
}
</style>
<section aria-label="Spot spread monitor">
<header><select aria-label="Market"></select><span class="status" role="status">Connecting…</span><button type="button">Pause</button></header>
<div class="content"></div>
<footer><span class="coverage"></span><span class="time"></span></footer>
</section>`

function add<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  text?: string,
) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  parent.append(node)
  return node
}

function draw(parent: HTMLElement, s: Snapshot) {
  parent.replaceChildren()
  const d = s.dispersion
  if (!d) {
    add(parent, 'div', 'No current quotes for this market.').className =
      'message'
    return
  }
  const metrics = add(parent, 'div')
  metrics.className = 'metrics'
  for (const [label, value, detail] of [
    ['Best bid', prices.format(d.bestBid.price), names[d.bestBid.venue]],
    ['Best ask', prices.format(d.bestAsk.price), names[d.bestAsk.venue]],
    [
      'BBO gap',
      d.gapBps.toFixed(2) + ' bps',
      d.gapBps < 0 ? 'Crossed book' : 'Ask vs. bid',
    ],
    ['Mid range', d.midRangeBps.toFixed(2) + ' bps', 'Across venues'],
  ]) {
    const metric = add(metrics, 'div')
    add(metric, 'small', label)
    add(metric, 'strong', value)
    add(metric, 'small', detail)
  }
  const wrap = add(parent, 'div')
  wrap.className = 'scroll'
  const table = add(wrap, 'table')
  const head = table.createTHead().insertRow()
  for (const label of [
    'Rank · Venue',
    'Bid',
    'Ask',
    'Spread (bps)',
    'History',
    'Min / Median / Max',
  ])
    add(head, 'th', label)
  const body = table.createTBody()
  for (const row of s.rows) {
    const tr = body.insertRow()
    const venue = tr.insertCell()
    add(venue, 'b', String(row.rank))
    venue.append(names[row.venue])
    tr.insertCell().textContent = prices.format(row.bid)
    tr.insertCell().textContent = prices.format(row.ask)
    tr.insertCell().textContent = row.spreadBps.toFixed(2)
    const range = [row.min, row.median, row.max]
      .map((n) => n.toFixed(2))
      .join(' / ')
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 100 24')
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.setAttribute('role', 'img')
    svg.setAttribute(
      'aria-label',
      row.history.length + ' samples, min / median / max in bps ' + range,
    )
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', row.history.length === 1 ? 'M0 12L100 12' : row.path)
    path.setAttribute('stroke-width', '1.6')
    path.setAttribute('vector-effect', 'non-scaling-stroke')
    svg.append(path)
    tr.insertCell().append(svg)
    add(tr.insertCell(), 'small', range)
  }
}

export function mount(
  target: HTMLElement | string,
  options: WidgetOptions = {},
): Widget {
  const host =
    typeof target === 'string'
      ? document.querySelector<HTMLElement>(target)
      : target
  if (!host) throw Error('Widget target missing')
  mounts.get(host)?.destroy()
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  root.innerHTML = template
  const get = (selector: string) => root.querySelector<HTMLElement>(selector)!
  const select = root.querySelector('select')!
  const pause = get('button'),
    status = get('.status'),
    content = get('.content')
  const endpoint = options.endpoint || host.dataset.endpoint || defaultEndpoint
  let symbol = options.symbol || host.dataset.symbol
  const delay = options.intervalMs ?? 5000
  let snapshots: Snapshot[] = []
  let timer: number | undefined
  let controller: AbortController | undefined
  let paused = false,
    stopped = false
  let mode = 'Connecting…'

  function render() {
    const snapshot = snapshots.find((s) => s.symbol === symbol)
    if (!snapshot) return
    draw(content, snapshot)
    const missing = snapshot.unavailable.map((v) => names[v])
    get('.coverage').textContent =
      snapshot.rows.length +
      ' venues' +
      (missing.length ? ' · Unavailable ' + missing.join(', ') : '')
    get('.time').textContent =
      'Sampled ' + new Date(snapshot.timestamp).toLocaleTimeString()
  }

  function report() {
    status.textContent = paused ? 'Paused' : mode
    status.toggleAttribute('data-muted', paused || mode !== 'Live')
  }

  async function refresh() {
    const current = (controller = new AbortController())
    const timeout = window.setTimeout(() => current.abort(), 20000)
    try {
      const response = await fetch(endpoint, {
        signal: current.signal,
        credentials: 'omit',
        cache: 'no-store',
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (stopped || controller !== current || paused) return
      snapshots = data.snapshots
      const symbols = snapshots.map((s) => s.symbol)
      symbol = symbol || symbols[0]
      if (!symbol || !symbols.includes(symbol)) throw Error()
      if (
        JSON.stringify([...select.options].map((o) => o.value)) !==
        JSON.stringify(symbols)
      ) {
        select.replaceChildren()
        for (const s of symbols) add(select, 'option', s)
      }
      select.value = symbol
      select.disabled = false
      mode = data.fixture ? 'Fixture' : 'Live'
      render()
    } catch {
      if (stopped || controller !== current || paused) return
      mode = 'Offline'
      select.disabled = true
      snapshots = []
      content.replaceChildren()
      get('.coverage').textContent = ''
      get('.time').textContent = ''
      add(content, 'div', 'Market data unavailable. Retrying…').className =
        'message'
    } finally {
      window.clearTimeout(timeout)
      if (!stopped && !paused && controller === current) {
        report()
        timer = window.setTimeout(
          refresh,
          Number.isFinite(delay) ? Math.max(delay, 1000) : 5000,
        )
      }
    }
  }

  select.onchange = () => {
    symbol = select.value
    render()
  }
  pause.onclick = () => {
    paused = !paused
    pause.textContent = paused ? 'Resume' : 'Pause'
    report()
    if (paused) {
      window.clearTimeout(timer)
      controller?.abort()
    } else void refresh()
  }
  const widget = {
    destroy() {
      if (stopped) return
      stopped = true
      window.clearTimeout(timer)
      controller?.abort()
      mounts.delete(host)
      root.replaceChildren()
    },
  }
  mounts.set(host, widget)
  void refresh()
  return widget
}

export function autoMount() {
  function scan() {
    document
      .querySelectorAll<HTMLElement>('[data-siebly-spread-sparkline-widget]')
      .forEach((host) => {
        if (!mounts.has(host)) mount(host)
      })
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', scan, { once: true })
  else scan()
}
