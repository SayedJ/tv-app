import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'xt-'))
process.env.LOCAL_DATA_DIR = dir
process.env.ADMIN_PASSWORD = 'admin'
process.env.RELAY_SECRET = 'x'

const xtreamApi = (await import('../api/xtream.js')).default
const relayApi = (await import('../api/relay.js')).default
const { xtreamLink } = await import('../lib/private.js')

const MOVIE = Buffer.alloc(20 * 1024 * 1024, 7) // 20 MB "movie"
const b64 = (s) => Buffer.from(s).toString('base64')
let panel, app, P, A

before(async () => {
  panel = createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    if (u.pathname === '/player_api.php') {
      res.setHeader('Content-Type', 'application/json')
      const now = Math.floor(Date.now() / 1000)
      const out = {
        get_vod_categories: [{ category_id: 3, category_name: 'Persian Movies' }],
        get_vod_streams: [{ stream_id: 55, name: 'Darya (2014)', stream_icon: 'http://img.example/p.jpg', rating: '7.4', category_id: 3, container_extension: 'mp4' }],
        get_vod_info: { info: { plot: 'A girl and a river.', genre: 'Drama', releasedate: '2014-05-01' }, movie_data: { stream_id: 55, name: 'Darya', container_extension: 'mp4' } },
        get_series_categories: [{ category_id: 9, category_name: 'Persian Series' }],
        get_series: [{ series_id: 12, name: 'Shahrzad', cover: 'https://img.example/s.jpg', rating: '8', category_id: 9, releaseDate: '2015' }],
        get_series_info: { info: { name: 'Shahrzad', plot: 'Tehran, 1950s.' }, episodes: { 2: [{ id: '902', episode_num: 1, title: 'S2 E1', container_extension: 'mkv' }], 1: [{ id: '901', episode_num: 1, title: 'Pilot', container_extension: 'mp4', info: { duration: '00:45:00' } }] } },
        get_short_epg: { epg_listings: [
          { title: b64('Old show'), start_timestamp: now - 7200, stop_timestamp: now - 3600 },
          { title: b64('اخبار'), description: b64('News'), start_timestamp: now - 600, stop_timestamp: now + 1200 },
          { title: b64('Football'), start_timestamp: now + 1200, stop_timestamp: now + 6000 }
        ] }
      }[u.searchParams.get('action')]
      return res.end(JSON.stringify(out ?? []))
    }
    if (u.pathname.startsWith('/movie/')) {
      // Range support like a real file server
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
      const start = m ? Number(m[1]) : 0
      const end = m && m[2] ? Math.min(Number(m[2]), MOVIE.length - 1) : MOVIE.length - 1
      res.statusCode = m ? 206 : 200
      res.setHeader('Content-Type', 'application/octet-stream')
      if (m) res.setHeader('Content-Range', `bytes ${start}-${end}/${MOVIE.length}`)
      return res.end(MOVIE.subarray(start, end + 1))
    }
    res.statusCode = 404; res.end()
  })
  await new Promise((ok) => panel.listen(0, '127.0.0.1', ok))
  P = `http://127.0.0.1:${panel.address().port}`

  mkdirSync(join(dir, 'tv'), { recursive: true })
  writeFileSync(join(dir, 'tv/private.json'), JSON.stringify({
    playlists: [{ id: 'pp1', name: 'Trial', url: `${P}/get.php?username=me&password=pw&type=m3u_plus&output=ts` }],
    channels: [{ id: 'p-gem', pl: 'pp1', sid: 101, name: 'GEM TV', urls: [`${P}/live/me/pw/101.m3u8`], cats: ['IR'], priv: true }]
  }))
  writeFileSync(join(dir, 'tv/state.json'), JSON.stringify({ playlists: [], channels: [], vip: [], hidden: [] }))

  app = createServer((req, res) => (req.url.startsWith('/api/relay') ? relayApi(req, res) : xtreamApi(req, res)))
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
  A = `http://127.0.0.1:${app.address().port}`
})
after(() => { panel.close(); app.close(); rmSync(dir, { recursive: true, force: true }) })

const xt = (q) => fetch(`${A}/api/xtream?${new URLSearchParams(q)}`, { headers: { 'x-admin-key': 'admin' } }).then(async (r) => ({ status: r.status, body: await r.json() }))

test('login boxes build the right link', () => {
  assert.equal(xtreamLink('cf.example.help/', 'me', 'p w'), 'http://cf.example.help/get.php?username=me&password=p%20w&type=m3u_plus&output=ts')
  assert.equal(xtreamLink('https://x.example:8080', 'a', 'b'), 'https://x.example:8080/get.php?username=a&password=b&type=m3u_plus&output=ts')
})

test('admin only', async () => {
  const r = await fetch(`${A}/api/xtream?pl=pp1&do=vod-cats`)
  assert.equal(r.status, 401)
})

test('movies: categories, list (http poster via relay), detail with signed play link', async () => {
  assert.deepEqual((await xt({ pl: 'pp1', do: 'vod-cats' })).body.cats, [{ id: '3', name: 'Persian Movies' }])
  const list = (await xt({ pl: 'pp1', do: 'vod', cat: '3' })).body.items
  assert.equal(list[0].name, 'Darya (2014)')
  assert.equal(list[0].year, '2014')
  assert.equal(list[0].rating, 7.4)
  assert.match(list[0].poster, /^\/api\/relay\?u=/)
  const m = (await xt({ pl: 'pp1', do: 'movie', id: '55' })).body
  assert.equal(m.plot, 'A girl and a river.')
  assert.match(m.play, /^\/api\/relay\?u=.+&s=/)
  assert.ok(!m.play.includes('pw'), 'login not visible in the link')
})

test('series: seasons sorted, episodes with play links', async () => {
  const list = (await xt({ pl: 'pp1', do: 'series' })).body.items
  assert.equal(list[0].poster, 'https://img.example/s.jpg') // https posters load directly
  const s = (await xt({ pl: 'pp1', do: 'show', id: '12' })).body
  assert.deepEqual(s.seasons.map((x) => x.n), [1, 2])
  assert.equal(s.seasons[0].episodes[0].title, 'Pilot')
  assert.match(s.seasons[0].episodes[0].play, /^\/api\/relay/)
})

test('TV guide: decodes titles, drops finished shows', async () => {
  const g = (await xt({ do: 'epg', ch: 'p-gem' })).body.items
  assert.deepEqual(g.map((e) => e.title), ['اخبار', 'Football'])
})

test('movie files are relayed in 8 MB pieces with seeking', async () => {
  const play = (await xt({ pl: 'pp1', do: 'movie', id: '55' })).body.play
  const first = await fetch(A + play, { headers: { Range: 'bytes=0-' } })
  assert.equal(first.status, 206)
  assert.equal(first.headers.get('content-range'), `bytes 0-${8 * 1024 * 1024 - 1}/${MOVIE.length}`)
  assert.equal(first.headers.get('content-type'), 'video/mp4')
  assert.equal(Number(first.headers.get('content-length')), 8 * 1024 * 1024)
  assert.equal((await first.arrayBuffer()).byteLength, 8 * 1024 * 1024)

  const seek = await fetch(A + play, { headers: { Range: 'bytes=15000000-' } })
  assert.equal(seek.headers.get('content-range'), `bytes 15000000-${MOVIE.length - 1}/${MOVIE.length}`)
  assert.equal((await seek.arrayBuffer()).byteLength, MOVIE.length - 15000000)
})
