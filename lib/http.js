// Small helpers shared by the API routes: auth checks, JSON + gzip responses.

import { timingSafeEqual } from 'node:crypto'
import { gzipSync } from 'node:zlib'

const same = (a, b) => {
  if (!a || !b) return false
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}

const header = (req, name) => req.headers[name] || req.headers[name.toLowerCase()] || ''

export const isAdmin = (req) => same(header(req, 'x-admin-key'), process.env.ADMIN_PASSWORD)

// Hourly GitHub Action and Vercel cron both use a shared secret.
export const isChecker = (req) => {
  const bearer = String(header(req, 'authorization')).replace(/^Bearer\s+/i, '')
  return (
    same(header(req, 'x-check-secret'), process.env.CHECK_SECRET) ||
    same(bearer, process.env.CHECK_SECRET) ||
    same(bearer, process.env.CRON_SECRET)
  )
}

export const vipCodeMatches = (req, state) => {
  const code = header(req, 'x-vip-code')
  const expected = state.vipCode || process.env.VIP_CODE
  return same(code, expected)
}

export function send(res, status, body, { cache = 'no-store', gzip = false } = {}) {
  const json = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', cache)
  if (gzip && json.length > 50_000) {
    // Keeps large catalogs well under the 4.5 MB function response limit.
    res.setHeader('Content-Encoding', 'gzip')
    res.setHeader('Vary', 'Accept-Encoding')
    res.end(gzipSync(json))
  } else {
    res.end(json)
  }
}

export const fail = (res, status, message) => send(res, status, { error: message })

export async function readBody(req) {
  if (req.body !== undefined) {
    return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body
  }
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}

export function requireMethod(req, res, ...methods) {
  if (methods.includes(req.method)) return true
  res.setHeader('Allow', methods.join(', '))
  fail(res, 405, `Use ${methods.join(' or ')}`)
  return false
}
