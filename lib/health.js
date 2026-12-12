// Stream health checks.
// Each URL gets one GET with a short timeout. We read only the first chunk.
//   1 = works in the browser (HTTPS + CORS allowed)
//   2 = stream is alive but browsers block it (HTTP-only or no CORS) -> plays in VLC
//   3 = down (error, timeout, or not a stream)

export const OK = 1
export const BLOCKED = 2
export const DOWN = 3

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

export async function probeUrl(url, { origin = 'https://example.com', timeoutMs = 8000 } = {}) {
  if (!/^https?:\/\//i.test(url)) return { code: DOWN, ms: 0, reason: 'unsupported protocol' }

  const started = Date.now()
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Origin: origin, Accept: '*/*' }
    })
    const ms = Date.now() - started

    if (!res.ok) {
      res.body?.cancel().catch(() => {})
      return { code: DOWN, ms, reason: `HTTP ${res.status}` }
    }

    let first = new Uint8Array()
    if (res.body) {
      const reader = res.body.getReader()
      const chunk = await reader.read()
      first = chunk.value || first
      reader.cancel().catch(() => {})
    }

    const head = new TextDecoder().decode(first.slice(0, 256))
    const type = res.headers.get('content-type') || ''
    const looksLikeStream =
      head.includes('#EXTM3U') ||
      first[0] === 0x47 || // MPEG-TS sync byte
      /mpegurl|mp2t|video\/|audio\/|dash\+xml|octet-stream/i.test(type)

    if (!looksLikeStream) return { code: DOWN, ms, reason: 'not a stream' }

    const finalUrl = res.url || url
    const allow = res.headers.get('access-control-allow-origin')
    const corsOk = allow === '*' || allow === origin
    const secure = finalUrl.startsWith('https:')

    if (secure && corsOk) return { code: OK, ms }
    return { code: BLOCKED, ms, reason: secure ? 'no CORS' : 'HTTP only' }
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
