import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'priv-'))
process.env.LOCAL_DATA_DIR = dir
process.env.ADMIN_PASSWORD = 'admin'
process.env.RELAY_SECRET = 'x'

const { xtreamFrom, loadPrivatePlaylist, toPrivateChannels } = await import('../lib/private.js')
const privateApi = (await import('../api/private.js')).default
const catalogApi = (await import('../api/catalog.js')).default
const healthApi = (await import('../api/health.js')).default

let panel, app, P, A
let apiCalls = 0

before(async () => {
  // Fake Xtream Codes panel
  panel = createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    if (u.pathname === '/player_api.php') {
      apiCalls++
      if (u.searchParams.get('password') !== 'pw') { res.setHeader('Content-Type', 'application/json'); return res.end('{"user_info":{"auth":0}}') }
      res.setHeader('Content-Type', 'application/json')
      if (u.searchParams.get('action') === 'get_live_categories') return res.end(JSON.stringify([{ category_id: '7', category_name: 'IR | GEM' }, { category_id: '8', category_name: 'IR | NEWS' }]))
      if (u.searchParams.get('action') === 'get_live_streams') return res.end(JSON.stringify([
        { stream_id: 101, name: 'GEM TV HD', stream_icon: 'http://l/gem.png', category_id: '7', epg_channel_id: 'gem.ir' },
        { stream_id: 102, name: 'GEM Series', category_id: '7' },
        { stream_id: 201, name: 'Iran International', category_id: '8' }
      ]))
    }
    if (u.pathname === '/get.php') {
      // M3U fallback with live + movies + series
      res.setHeader('Content-Type', 'audio/x-mpegurl')
      return res.end(`#EXTM3U\n#EXTINF:-1 group-title="IR | GEM",GEM Kids\n${P}/live/u/pw/301.${u.searchParams.get('output')}\n#EXTINF:-1 group-title="Movies",Some Film\n${P}/movie/u/pw/9.mkv\n#EXTINF:-1 group-title="Series",Some Show\n${P}/series/u/pw/8.mp4\n`)
    }
    res.statusCode = 404; res.end()
  })
  await new Promise((ok) => panel.listen(0, '127.0.0.1', ok))
  P = `http://127.0.0.1:${panel.address().port}`

  app = createServer((req, res) => {
    const path = req.url.split('?')[0]
    if (path === '/api/private') return privateApi(req, res)
    if (path === '/api/catalog') return catalogApi(req, res)
    if (path === '/api/health') return healthApi(req, res)
    res.statusCode = 404; res.end()
  })
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
  A = `http://127.0.0.1:${app.address().port}`
})
after(() => { panel.close(); app.close(); rmSync(dir, { recursive: true, force: true }) })

test('reads the login from an Xtream M3U link', () => {
  assert.deepEqual(xtreamFrom('http://cf.example.help/get.php?username=me&password=pw&type=m3u_plus&output=ts'),
    { base: 'http://cf.example.help', user: 'me', pass: 'pw' })
  assert.equal(xtreamFrom('https://iptv-org.github.io/iptv/countries/ir.m3u'), null)
})

test('Xtream: only live channels, provider groups kept, HLS links', async () => {
  const raw = await loadPrivatePlaylist(`${P}/get.php?username=u&password=pw&type=m3u_plus&output=ts`)
  assert.equal(raw.length, 3)
  const ch = toPrivateChannels(raw, 'pp1')
  assert.deepEqual(ch[0].cats, ['IR | GEM'])
  assert.equal(ch[0].urls[0], `${P}/live/u/pw/101.m3u8`)
  assert.ok(ch.every((c) => c.id.startsWith('p-') && c.priv))
})

test('wrong login gives a clear message', async () => {
  await assert.rejects(loadPrivatePlaylist(`${P}/get.php?username=u&password=bad&output=ts`), /trial may have ended|refused/)
})

test('plain M3U fallback drops movies and series and asks for HLS', async () => {
  const raw = await loadPrivatePlaylist(`${P}/get.php?type=m3u_plus&output=ts&u=1`)
  assert.equal(raw.length, 1)
  assert.equal(raw[0].urls[0], `${P}/live/u/pw/301.m3u8`)
})

test('API: admin only, private never in public list or the hourly check', async () => {
  assert.equal((await fetch(`${A}/api/private`)).status, 401)

  const add = await fetch(`${A}/api/private`, {
    method: 'POST', headers: { 'x-admin-key': 'admin', 'content-type': 'application/json' },
    body: JSON.stringify({ url: `${P}/get.php?username=u&password=pw&type=m3u_plus&output=ts`, name: 'Trial' })
  })
  const r = await add.json()
  assert.equal(add.status, 200, JSON.stringify(r))
  assert.equal(r.added, 3)
  assert.equal(r.groups, 2)
  assert.ok(!r.playlist.url.includes('password=pw'), 'password masked in response')

  const list = await (await fetch(`${A}/api/private`, { headers: { 'x-admin-key': 'admin' } })).json()
  assert.equal(list.channels.length, 3)
  assert.match(list.channels[0].relay[0], /^\/api\/relay\?u=.+&s=.+/)
  assert.ok(!list.playlists[0].url.includes('pw'))

  const pub = await (await fetch(`${A}/api/catalog`)).json()
  assert.equal(pub.channels.filter((c) => c.id.startsWith('p-')).length, 0)

  process.env.CHECK_SECRET = 'chk'
  const health = await (await fetch(`${A}/api/health`, { headers: { 'x-check-secret': 'chk' } })).json()
  assert.equal(health.channels.filter((c) => c.id.startsWith('p-')).length, 0)
})
