// GET /api/relay?id=<channel>&i=<source>[&v=<vip code>]  -> starts a relayed stream
// GET /api/relay?u=<encoded url>&s=<signature>            -> playlists and video chunks
//
// Playlists are rewritten so every chunk also comes through here.
// Chunks are cached at the edge, so viewers of the same channel share one download.

import { readState } from '../lib/store.js'
import { isAdmin } from '../lib/http.js'
import { verify, decodeUrl, rewritePlaylist, overLimit, countBytes } from '../lib/relay.js'

export const config = { maxDuration: 30 }

const UA = 'VLC/3.0.20 LibVLC/3.0.20'
const MAX_PLAYLIST = 2 * 1024 * 1024
const FILE_CHUNK = 8 * 1024 * 1024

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
    // Movie and episode files: serve at most 8 MB per request. The browser asks
    // for the next piece as it plays, and seeking works. Keeps each request
    // well inside the function time limit.
    const isFile = /\/(movie|series)\/[^/]+\/[^/]+\/[^/]+\.\w+$/i.test(new URL(target).pathname)
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
    if (m) {
      const start = Number(m[1])
      const end = isFile ? Math.min(m[2] ? Number(m[2]) : Infinity, start + FILE_CHUNK - 1) : (m[2] ? Number(m[2]) : '')
      headers.Range = `bytes=${start}-${end}`
    } else if (req.headers.range) {
      headers.Range = req.headers.range
    } else if (isFile) {
      headers.Range = `bytes=0-${FILE_CHUNK - 1}`
    }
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

    // Video chunk: stream it straight through and count the bytes.
    // No Content-Length: fetch() may have unpacked a gzipped body, so the
    // upstream length can be wrong. Chunked transfer is always correct.
    res.statusCode = upstream.status
    const ext = (target.match(/\.(\w+)(?:\?|$)/) || [])[1]?.toLowerCase()
    const fallbackType = { mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }[ext] || 'video/mp2t'
    const upType = upstream.headers.get('content-type') || ''
    res.setHeader('Content-Type', !upType || /octet-stream/i.test(upType) ? fallbackType : upType)
    const range = upstream.headers.get('content-range')
    if (range && upstream.status === 206) {
      res.setHeader('Content-Range', range)
      res.setHeader('Accept-Ranges', 'bytes')
      // Safe to send the length for ranges of plain (not gzipped) files; video players want it
      const r = /bytes (\d+)-(\d+)\//.exec(range)
      if (r && !upstream.headers.get('content-encoding')) res.setHeader('Content-Length', Number(r[2]) - Number(r[1]) + 1)
      res.setHeader('Cache-Control', 'private, max-age=600')
    } else {
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300')
    }

    let closed = false
    res.on('close', () => { closed = true; reader.cancel().catch(() => {}) })

    let bytes = firstChunk.length
    if (firstChunk.length) res.write(firstChunk)
    while (!closed) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      if (!res.write(value)) await new Promise((ok) => res.once('drain', ok).once('close', ok))
    }
    res.end()
    await countBytes(bytes)
  } catch (err) {
    console.error(err)
    if (!res.headersSent) fail(res, 502, 'The stream broke off.')
    else res.end()
  } finally {
    clearTimeout(timer)
  }
}
