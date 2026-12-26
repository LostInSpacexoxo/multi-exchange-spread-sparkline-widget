import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fixtureSource, publicBook } from './books.js'
import { SpreadEngine } from './engine.js'

export function createProxy({
  symbols = ['BTC/USDT'],
  fixture = false,
}: { symbols?: string[]; fixture?: boolean } = {}) {
  const engine = new SpreadEngine(
    symbols,
    fixture ? fixtureSource() : publicBook,
  )
  const demo = readFileSync(new URL('../demo/index.html', import.meta.url))
  const script = readFileSync(new URL('../dist/widget.js', import.meta.url))
  const module = readFileSync(new URL('../dist/widget.mjs', import.meta.url))
  let cache = '',
    updated = 0
  let pending: Promise<string> | undefined
  async function sample() {
    if (fixture && !cache) for (let i = 0; i < 39; i++) await engine.poll()
    const snapshots = await engine.poll()
    cache = JSON.stringify({ fixture, snapshots })
    updated = Date.now()
    return cache
  }
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end()
      return
    }
    const path = req.url?.split('?')[0]
    if (path === '/' || path === '/demo/index.html' || path === '/index.html') {
      res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(demo)
    } else if (path === '/widget.js' || path === '/widget.mjs') {
      res
        .writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
        .end(path === '/widget.js' ? script : module)
    } else if (path === '/api/snapshot') {
      try {
        const data =
          cache && Date.now() - updated < 3000
            ? cache
            : await (pending ??= sample().finally(() => {
                pending = undefined
              }))
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(data)
      } catch {
        res.writeHead(503).end()
      }
    } else res.writeHead(404).end()
  })
}
