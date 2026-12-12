// Stream health checks.
// A browser plays HLS by loading the main playlist, then a video playlist,
// then video chunks. Every one of those must use HTTPS and allow our site
// (CORS), so we follow the chain down to the first chunk.
//   1 = works in the browser
//   2 = stream is alive but browsers block it (HTTP-only or CORS) -> plays in VLC
//   3 = down (error, timeout, or not a stream)

export const OK = 1
export const BLOCKED = 2
export const DOWN = 3

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const MAX_PLAYLIST_BYTES = 256 * 1024

// One request. Reads the whole body for playlists (capped), only the first chunk otherwise.
async function hop(url, { origin, signal, range, allowHttp }) {
  const headers = { 'User-Agent': UA, Origin: origin, Accept: '*/*' }
  if (range) headers.Range = 'bytes=0-2047'
  const res = await fetch(url, { method: 'GET', redirect: 'follow', signal, headers })

  const finalUrl = res.url || url
  const allow = res.headers.get('access-control-allow-origin')
  const secure = allowHttp || finalUrl.startsWith('https:')
  const browserOk = secure && (allow === '*' || allow === origin)
  const type = res.headers.get('content-type') || ''

  if (!res.ok && res.status !== 206) {
    res.body?.cancel().catch(() => {})
    return { ok: false, reason: `HTTP ${res.status}` }
  }

  // Read the first chunk. If it's a playlist, keep reading (capped) so we can
  // find the next URI; otherwise stop — one chunk proves media is flowing.
  let bytes = new Uint8Array()
  if (res.body) {
    const reader = res.body.getReader()
    const parts = []
    let size = 0
    let playlist = false
    for (;;) {
      const { value, done } = await reader.read()
      if (done || !value) break
      if (parts.length === 0) playlist = new TextDecoder().decode(value.slice(0, 32)).includes('#EXTM3U')
      parts.push(value)
      size += value.length
      if (!playlist || size > MAX_PLAYLIST_BYTES) break
    }
    reader.cancel().catch(() => {})
    bytes = new Uint8Array(size)
    let offset = 0
    for (const part of parts) { bytes.set(part, offset); offset += part.length }
  }

  return { ok: true, finalUrl, browserOk, type, bytes, why: secure ? 'CORS' : 'HTTP only' }
}

// First URI line in a playlist (a variant playlist or a media chunk).
function firstUri(text, base) {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#')) {
      const m = line.match(/URI="([^"]+)"/) // e.g. #EXT-X-MAP
      if (m && line.startsWith('#EXT-X-MAP')) return new URL(m[1], base).href
      continue
    }
    try { return new URL(line, base).href } catch { return null }
  }
  return null
}

// allowHttp is only for tests against a local http server.
export async function probeUrl(url, { origin = 'https://example.com', timeoutMs = 8000, allowHttp = false } = {}) {
  if (!/^https?:\/\//i.test(url)) return { code: DOWN, ms: 0, reason: 'unsupported protocol' }

  const started = Date.now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const opts = { origin, signal: ctrl.signal, allowHttp }

  try {
    let current = url
    let browserOk = true
    let why = ''

    // main playlist -> (video playlist) -> first chunk
    for (let depth = 0; depth < 3; depth++) {
      const r = await hop(current, { ...opts, range: depth > 0 })
      if (!r.ok) return { code: DOWN, ms: Date.now() - started, reason: r.reason }
      if (!r.browserOk && browserOk) { browserOk = false; why = r.why }

      const head = new TextDecoder().decode(r.bytes.slice(0, 32))
      const isPlaylist = head.includes('#EXTM3U')
      const isMedia = r.bytes[0] === 0x47 || /mp2t|video\/|audio\/|octet-stream|mp4/i.test(r.type)

      if (!isPlaylist) {
        if (depth === 0 && !isMedia && !/dash\+xml/i.test(r.type)) {
          return { code: DOWN, ms: Date.now() - started, reason: 'not a stream' }
        }
        break // reached a media chunk (or a DASH manifest) — the chain works
      }

      const next = firstUri(new TextDecoder().decode(r.bytes), r.finalUrl)
      if (!next) {
        return { code: DOWN, ms: Date.now() - started, reason: 'empty playlist' }
      }
      current = next
    }

    const ms = Date.now() - started
    return browserOk ? { code: OK, ms } : { code: BLOCKED, ms, reason: why }
  } catch (err) {
    return {
      code: DOWN,
      ms: Date.now() - started,
      reason: err.name === 'AbortError' ? 'timeout' : 'unreachable'
    }
  } finally {
    clearTimeout(timer)
  }
}

// Checks a channel's URLs in order and stops at the first one that plays
// in the browser. Returns [code, bestUrlIndex, ms, checkedAtSeconds].
export async function probeChannel(channel, opts) {
  let best = { code: DOWN, idx: 0, ms: 0 }
  for (let i = 0; i < channel.urls.length && i < 4; i++) {
    const r = await probeUrl(channel.urls[i], opts)
    if (r.code < best.code) best = { code: r.code, idx: i, ms: r.ms }
    if (r.code === OK) break
  }
  return [best.code, best.idx, best.ms, Math.floor(Date.now() / 1000)]
}

// Runs probes with a fixed number of workers. Stops early when the
// deadline passes so serverless functions don't time out.
export async function checkMany(channels, { concurrency = 40, deadline = Infinity, ...opts } = {}) {
  const results = {}
  let next = 0

  async function worker() {
    while (next < channels.length && Date.now() < deadline) {
      const ch = channels[next++]
      results[ch.id] = await probeChannel(ch, opts)
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, channels.length) }, worker))
  return results
}

// Oldest / never-checked first.
export function pickStalest(channels, status, limit) {
  const age = (ch) => (status.s[ch.id] ? status.s[ch.id][3] : 0)
  return [...channels].sort((a, b) => age(a) - age(b)).slice(0, limit)
}
