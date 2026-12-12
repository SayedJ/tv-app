// GET /api/relay?id=<channel>&i=<source>[&v=<vip code>]  -> starts a relayed stream
// GET /api/relay?u=<encoded url>&s=<signature>            -> playlists and video chunks
//
// Playlists are rewritten so every chunk also comes through here.
// Chunks are cached at the edge, so viewers of the same channel share one download.

import { Readable } from 'node:stream'
import { readState } from '../lib/store.js'
import { isAdmin } from '../lib/http.js'
import { verify, decodeUrl, rewritePlaylist, overLimit, countBytes } from '../lib/relay.js'

export const config = { maxDuration: 30 }

const UA = 'VLC/3.0.20 LibVLC/3.0.20'
const MAX_PLAYLIST = 2 * 1024 * 1024

const fail = (res, status, message) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(message)
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Use GET')
  const q = new URL(req.url, 'http://x').searchParams

  let target
  let entry = false
  try {
    const state = await readState()
    if (state.relayEnabled === false) return fail(res, 403, 'The relay is turned off by the admin.')

    if (q.get('id')) {
      // Start of a stream: look the URL up ourselves, apply VIP rules
      entry = true
      const ch = state.channels.find((c) => c.id === q.get('id'))
      if (!ch || state.hidden.includes(ch.id)) return fail(res, 404, 'Channel not found.')
      if (state.vip.includes(ch.id) && !isAdmin(req)) {
        const code = state.vipCode || process.env.VIP_CODE
        if (!code || q.get('v') !== code) return fail(res, 401, 'VIP code required.')
      }
      target = ch.urls[Number(q.get('i')) || 0]
      if (!target) return fail(res, 404, 'No such source.')
    } else {
      if (!verify(q.get('u'), q.get('s'))) return fail(res, 403, 'Bad relay link.')
      target = decodeUrl(q.get('u'))
    }
    if (!/^https?:\/\//i.test(target)) return fail(res, 400, 'Unsupported stream address.')
    if (await overLimit()) return fail(res, 429, 'The relay has used its data for this month.')
  } catch (err) {
    console.error(err)
    return fail(res, 500, 'Relay error.')
  }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 20_000)
  let upstream
  try {
    const headers = { 'User-Agent': UA, Accept: '*/*' }
    if (req.headers.range) headers.Range = req.headers.range
    upstream = await fetch(target, { redirect: 'follow', signal: ctrl.signal, headers })
  } catch {
    clearTimeout(timer)
    return fail(res, 502, 'The stream did not answer.')
  }

  if (!upstream.ok && upstream.status !== 206) {
    clearTimeout(timer)
    upstream.body?.cancel().catch(() => {})
    return fail(res, upstream.status === 404 ? 404 : 502, `The stream answered ${upstream.status}.`)
  }

  const reader = upstream.body.getReader()
  const first = await reader.read().catch(() => ({ done: true }))
  const firstChunk = first.value || new Uint8Array()
  const looksLikePlaylist = new TextDecoder().decode(firstChunk.slice(0, 32)).includes('#EXTM3U')

  try {
    if (looksLikePlaylist) {
      // Read the whole playlist, rewrite its links, send it back
      const parts = [firstChunk]
      let size = firstChunk.length
      while (size < MAX_PLAYLIST) {
        const { value, done } = await reader.read()
        if (done) break
        parts.push(value)
        size += value.length
      }
      reader.cancel().catch(() => {})
      const text = Buffer.concat(parts.map((p) => Buffer.from(p))).toString('utf8')
      const body = rewritePlaylist(text, upstream.url || target)
      await countBytes(size)

      res.statusCode = 200
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl')
      // Live playlists change every few seconds; entry playlists depend on the VIP code
      res.setHeader('Cache-Control', entry ? 'private, no-store' : 'public, max-age=1, s-maxage=2')
      return res.end(body)
    }

    // Video chunk: stream it straight through and count the bytes
    res.statusCode = upstream.status
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp2t')
    const len = upstream.headers.get('content-length')
    if (len) res.setHeader('Content-Length', len)
    const range = upstream.headers.get('content-range')
    if (range) res.setHeader('Content-Range', range)
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')

    let bytes = firstChunk.length
    const rest = new ReadableStream({
      start(c) { if (firstChunk.length) c.enqueue(firstChunk) },
      async pull(c) {
        const { value, done } = await reader.read()
        if (done) return c.close()
        bytes += value.length
        c.enqueue(value)
      },
      cancel() { reader.cancel().catch(() => {}) }
    })
    await new Promise((resolve) => {
      const node = Readable.fromWeb(rest)
      node.on('error', resolve)
      res.on('close', resolve)
      node.pipe(res)
    })
    await countBytes(bytes)
  } catch (err) {
    console.error(err)
    if (!res.headersSent) fail(res, 502, 'The stream broke off.')
    else res.end()
  } finally {
    clearTimeout(timer)
  }
}
