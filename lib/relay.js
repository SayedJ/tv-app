// Stream relay helpers.
// The relay fetches a stream on the server and serves it from our own HTTPS
// origin, so browsers can play streams that are HTTP-only or block other sites.
// Only URLs signed by us can be relayed, so it can't be used as an open proxy.

import { createHmac, timingSafeEqual } from 'node:crypto'
import { readUsage, writeUsage } from './store.js'

const secret = () => process.env.RELAY_SECRET || process.env.CHECK_SECRET || 'dev-relay-secret'

export const sign = (encoded) => createHmac('sha256', secret()).update(encoded).digest('base64url').slice(0, 22)

export function verify(encoded, sig) {
  if (!encoded || !sig) return false
  const a = Buffer.from(sign(encoded))
  const b = Buffer.from(String(sig))
  return a.length === b.length && timingSafeEqual(a, b)
}

export const encodeUrl = (url) => Buffer.from(url).toString('base64url')
export const decodeUrl = (encoded) => Buffer.from(encoded, 'base64url').toString('utf8')

export function relayLink(absoluteUrl) {
  const u = encodeUrl(absoluteUrl)
  return `/api/relay?u=${u}&s=${sign(u)}`
}

// Rewrites every URI in an HLS playlist so it goes through the relay.
export function rewritePlaylist(text, baseUrl) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim()
      if (!t) return line
      if (t.startsWith('#')) {
        // #EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, #EXT-X-I-FRAME-STREAM-INF ...
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
          try { return `URI="${relayLink(new URL(uri, baseUrl).href)}"` } catch { return _m }
        })
      }
      try { return relayLink(new URL(t, baseUrl).href) } catch { return line }
    })
    .join('\n')
}

// ── Monthly data cap ────────────────────────────────────────────────
// Vercel's free plan allows ~10 GB/month out of server code. We stop at a
// lower limit so the account is never paused. Bytes are counted per
// function instance and saved every couple of minutes.

const GB = 1024 ** 3
export const limitBytes = () => Number(process.env.RELAY_LIMIT_GB || 8) * GB
const thisMonth = () => new Date().toISOString().slice(0, 7)

let pending = 0
let lastFlush = Date.now()
let cached = { at: 0, value: { month: '', bytes: 0 } }

export async function currentUsage(fresh = false) {
  if (!fresh && Date.now() - cached.at < 60_000) return cached.value
  const u = await readUsage(fresh)
  cached = { at: Date.now(), value: u.month === thisMonth() ? u : { month: thisMonth(), bytes: 0 } }
  return cached.value
}

export async function overLimit() {
  const u = await currentUsage()
  return u.bytes + pending >= limitBytes()
}

export async function countBytes(n) {
  pending += n
  if (Date.now() - lastFlush < 120_000) return
  await flushUsage()
}

export async function flushUsage() {
  if (!pending) return
  const add = pending
  pending = 0
  lastFlush = Date.now()
  try {
    const u = await currentUsage(true)
    const next = { month: thisMonth(), bytes: (u.month === thisMonth() ? u.bytes : 0) + add }
    await writeUsage(next)
    cached = { at: Date.now(), value: next }
  } catch {
    pending += add // try again next time
  }
}
