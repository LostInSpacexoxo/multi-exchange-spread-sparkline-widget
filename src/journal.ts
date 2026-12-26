import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Limit } from './trading.js'

export const caps = Object.freeze({
  order: 25,
  session: 75,
  daily: 150,
  open: 4,
})
interface Entry extends Limit {
  ref: string
  timestamp: number
  cents: number
  owner: string
  id?: string
  status: 'pending' | 'open' | 'cancelling' | 'cancelled'
}
let sessionCents = 0

// Serialize read/check/write across CLI processes. A crashed writer leaves a
// lock and blocks further mutations until the journal has been reconciled.
function transact<T>(fn: (entries: Entry[]) => T, write = true): T {
  const dir = join(homedir(), '.spread-sparkline')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'orders.json')
  const lock = join(dir, 'lock')
  try {
    mkdirSync(lock)
  } catch {
    throw Error('Order journal locked')
  }
  try {
    let entries: Entry[]
    try {
      entries = JSON.parse(readFileSync(file, 'utf8'))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        throw Error('Unreadable journal', { cause: e })
      entries = []
    }
    if (
      !Array.isArray(entries) ||
      entries.some(
        (e) =>
          !Number.isSafeInteger(e.cents) ||
          e.cents <= 0 ||
          !Number.isSafeInteger(e.timestamp),
      )
    )
      throw Error('Invalid journal')
    const result = fn(entries)
    if (write) {
      const temp = join(lock, 'next')
      writeFileSync(temp, JSON.stringify(entries), {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      })
      renameSync(temp, file)
    }
    return result
  } finally {
    rmdirSync(lock)
  }
}

export function reserve(limit: Limit, cents: number, owner: string) {
  const ref = transact((entries) => {
    const timestamp = Date.now()
    const total = entries
      .filter((e) => e.timestamp > timestamp - 86400000)
      .reduce((sum, e) => sum + e.cents, 0)
    if (sessionCents + cents > caps.session * 100)
      throw Error('Session cap exceeded')
    if (total + cents > caps.daily * 100) throw Error('24-hour cap exceeded')
    if (entries.filter((e) => e.status !== 'cancelled').length >= caps.open)
      throw Error('Open order cap reached')
    const ref = randomUUID()
    entries.push({ ...limit, ref, owner, cents, timestamp, status: 'pending' })
    return ref
  })
  sessionCents += cents
  return ref
}

export function owned(ref: string, owner?: string) {
  return transact((entries) => {
    const entry = entries.find((e) => e.ref === ref)
    if (
      !entry?.id ||
      entry.status !== 'open' ||
      (owner !== undefined && entry.owner !== owner)
    )
      throw Error('No matching owned open order')
    if (owner !== undefined) entry.status = 'cancelling'
    return { ...entry, id: entry.id }
  }, owner !== undefined)
}

export function finish(
  ref: string,
  expected: Entry['status'],
  status: Entry['status'],
  id?: string,
) {
  transact((entries) => {
    const entry = entries.find((e) => e.ref === ref && e.status === expected)
    if (!entry) throw Error('Reconcile order journal')
    entry.status = status
    if (id) entry.id = id
  })
}
