import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

// Local data instead of Blob, tiny monthly cap so we can hit it
const dir = mkdtempSync(join(tmpdir(), 'relay-'))
process.env.LOCAL_DATA_DIR = dir
process.env.RELAY_SECRET = 'test-secret'
process.env.ADMIN_PASSWORD = 'admin'

const { rewritePlaylist, relayLink, sign, verify, encodeUrl, flushUsage } = await import('../lib/relay.js')
const relay = (await import('../api/relay.js')).default

let upstream, app, up, base
const TS = Buffer.alloc(188 * 10, 0); TS[0] = 0x47

before(async () => {
  // Fake HTTP-only stream with a locked-down CORS header (the "VLC only" case)
  upstream = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', 'https://someone-else.example')
    if (req.url === '/live/master.m3u8') { res.setHeader('Content-Type', 'application/vnd.apple.mpegurl'); return res.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8\n') }
    if (req.url === '/live/low.m3u8') { res.setHeader('Content-Type', 'application/vnd.apple.mpegurl'); return res.end('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\n#EXTINF:6,\nseg1.ts\n') }
    if (req.url === '/live/seg1.ts') { res.setHeader('Content-Type', 'video/mp2t'); return res.end(TS) }
    if (req.url === '/live/gz.ts') {
      // Some servers gzip chunks; fetch() unpacks them, so the original length is wrong
      const gz = gzipSync(TS)
      res.setHeader('Content-Type', 'video/mp2t'); res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Content-Length', gz.length)
      return res.end(gz)
    }
    res.statusCode = 404; res.end()
  })
  await new Promise((ok) => upstream.listen(0, '127.0.0.1', ok))
  up = `http://127.0.0.1:${upstream.address().port}`

  mkdirSync(join(dir, 'tv'), { recursive: true })
  writeFileSync(join(dir, 'tv/state.json'), JSON.stringify({
    playlists: [], hidden: [], vip: ['vipch'], vipCode: 'gold',
    channels: [
      { id: 'free', num: 1, name: 'Free', urls: [`${up}/live/master.m3u8`], cats: [], pl: 'p' },
      { id: 'vipch', num: 2, name: 'VIP', urls: [`${up}/live/master.m3u8`], cats: [], pl: 'p' }
    ]
  }))

  app = createServer((req, res) => relay(req, res))
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${app.address().port}`
})
after(() => { upstream.close(); app.close(); rmSync(dir, { recursive: true, force: true }) })

test('rewritePlaylist sends every link through the relay, including key URIs', () => {
  const out = rewritePlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXTINF:6,\na/seg.ts\n', 'http://x.test/live/p.m3u8')
  const lines = out.split('\n')
  assert.match(lines[1], /URI="\/api\/relay\?u=.+&s=.+"/)
  assert.equal(lines[3], relayLink('http://x.test/live/a/seg.ts'))
})

test('signatures: valid passes, tampered fails', () => {
  const u = encodeUrl('http://x.test/a.ts')
  assert.equal(verify(u, sign(u)), true)
  assert.equal(verify(encodeUrl('http://evil.test/'), sign(u)), false)
})

test('full chain plays through the relay: master -> variant -> chunk', async () => {
  const master = await fetch(`${base}/api/relay?id=free&i=0`)
  assert.equal(master.status, 200)
  const variantLink = (await master.text()).split('\n').find((l) => l.startsWith('/api/relay'))
  const variant = await fetch(base + variantLink)
  const lines = (await variant.text()).split('\n')
  const segLink = lines.find((l) => l.startsWith('/api/relay'))
  const seg = await fetch(base + segLink)
  assert.equal(seg.status, 200)
  assert.equal(seg.headers.get('content-type'), 'video/mp2t')
  const body = Buffer.from(await seg.arrayBuffer())
  assert.equal(body.length, TS.length)
  assert.equal(body[0], 0x47)
})

test('gzipped chunks arrive whole (no wrong Content-Length)', async () => {
  const link = relayLink(`${up}/live/gz.ts`)
  const seg = await fetch(base + link)
  assert.equal(seg.status, 200)
  const body = Buffer.from(await seg.arrayBuffer())
  assert.equal(body.length, TS.length)
  assert.equal(body[0], 0x47)
})

test('not an open proxy: unsigned or forged links are refused', async () => {
  const u = encodeUrl('http://example.com/')
  assert.equal((await fetch(`${base}/api/relay?u=${u}`)).status, 403)
  assert.equal((await fetch(`${base}/api/relay?u=${u}&s=forged`)).status, 403)
  assert.equal((await fetch(`${base}/api/relay?id=nope`)).status, 404)
})

test('VIP channels need the code', async () => {
  assert.equal((await fetch(`${base}/api/relay?id=vipch&i=0`)).status, 401)
  assert.equal((await fetch(`${base}/api/relay?id=vipch&i=0&v=wrong`)).status, 401)
  assert.equal((await fetch(`${base}/api/relay?id=vipch&i=0&v=gold`)).status, 200)
})

test('stops at the monthly limit', async () => {
  await flushUsage()
  const month = new Date().toISOString().slice(0, 7)
  writeFileSync(join(dir, 'tv/usage.json'), JSON.stringify({ month, bytes: 9 * 1024 ** 3 }))
  // usage is cached for a minute inside the module; force a fresh read
  const { currentUsage } = await import('../lib/relay.js')
  await currentUsage(true)
  assert.equal((await fetch(`${base}/api/relay?id=free&i=0`)).status, 429)
})
