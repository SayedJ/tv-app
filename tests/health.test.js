import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { probeUrl, OK, BLOCKED, DOWN } from '../lib/health.js'

// Fake stream server. Paths decide what each hop returns.
const ORIGIN = 'https://tv.example'
let server
let base

const routes = {
  // fully open stream: master -> variant -> chunk
  '/open/master.m3u8': { cors: '*', body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow/index.m3u8\n' },
  '/open/low/index.m3u8': { cors: '*', body: '#EXTM3U\n#EXTINF:6,\nseg1.ts\n' },
  '/open/low/seg1.ts': { cors: '*', ts: true },

  // the IRIB 3 case: master allows everyone, variant only allows its own site
  '/locked/master.m3u8': { cors: '*', body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n' },
  '/locked/v.m3u8': { cors: 'https://telewebion.ir', body: '#EXTM3U\n#EXTINF:6,\ns.ts\n' },
  '/locked/s.ts': { cors: 'https://telewebion.ir', ts: true },

  // variant missing
  '/broken/master.m3u8': { cors: '*', body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\ngone.m3u8\n' },

  // not a stream at all
  '/html': { cors: '*', body: '<html>hello</html>', type: 'text/html' }
}

before(async () => {
  server = createServer((req, res) => {
    const r = routes[req.url.split('?')[0]]
    if (!r) { res.statusCode = 404; return res.end('nope') }
    res.setHeader('Access-Control-Allow-Origin', r.cors)
    if (r.ts) {
      res.setHeader('Content-Type', 'video/mp2t')
      const buf = Buffer.alloc(376, 0); buf[0] = 0x47; buf[188] = 0x47
      return res.end(buf)
    }
    res.setHeader('Content-Type', r.type || 'application/vnd.apple.mpegurl')
    res.end(r.body)
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

// The fake server is plain http, so even a perfect chain is "browser-blocked"
// (http). Test the CORS logic by checking the reason, and the down cases by code.
test('open chain: alive, only blocked because the test server is http', async () => {
  const r = await probeUrl(`${base}/open/master.m3u8`, { origin: ORIGIN })
  assert.equal(r.code, BLOCKED)
  assert.equal(r.reason, 'HTTP only')
})

test('open chain with https rule relaxed = works in browser', async () => {
  const r = await probeUrl(`${base}/open/master.m3u8`, { origin: ORIGIN, allowHttp: true })
  assert.equal(r.code, OK)
})

test('variant locked to another site is caught (the IRIB 3 bug)', async () => {
  const r = await probeUrl(`${base}/locked/master.m3u8`, { origin: ORIGIN, allowHttp: true })
  assert.equal(r.code, BLOCKED)
  assert.equal(r.reason, 'CORS')
})

test('missing variant playlist = down', async () => {
  const r = await probeUrl(`${base}/broken/master.m3u8`, { origin: ORIGIN })
  assert.equal(r.code, DOWN)
})

test('html page = down', async () => {
  const r = await probeUrl(`${base}/html`, { origin: ORIGIN })
  assert.equal(r.code, DOWN)
})

test('unreachable = down', async () => {
  const r = await probeUrl('http://127.0.0.1:1/x.m3u8', { origin: ORIGIN, timeoutMs: 2000 })
  assert.equal(r.code, DOWN)
})
