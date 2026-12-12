import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseM3U } from '../lib/m3u.js'
import { classify, isAdult } from '../lib/classify.js'
import { applyPlaylist, removePlaylist } from '../lib/catalog.js'

const sample = `#EXTM3U x-tvg-url="http://epg"
#EXTINF:-1 tvg-id="IRIBVarzesh.ir@HD" tvg-logo="https://l/v.png" group-title="Sports",IRIB Varzesh (1080p)
https://example.com/varzesh.m3u8
#EXTINF:-1 tvg-id="TOLOnews.af" group-title="News",TOLOnews
http://example.com/tolo.m3u8
#EXTINF:-1 tvg-id="BBCPersian.uk" group-title="News",BBC Persian
https://example.com/bbcp.m3u8
#EXTINF:-1 group-title="Undefined",شبکه نسیم
https://example.com/nasim.m3u8
#EXTINF:-1 tvg-id="X.us" group-title="XXX",Hot Adult
https://example.com/x.m3u8
#EXTINF:-1 tvg-id="IRIBVarzesh.ir@HD" group-title="Sports",IRIB Varzesh (1080p)
https://backup.example.com/varzesh.m3u8
#EXTINF:-1 tvg-id="MBCPremium.ae" group-title="Movies",MBC Premium, Max
relative/stream.m3u8`

test('parses, merges backups, resolves relative urls', () => {
  const ch = parseM3U(sample, 'https://lists.example.com/a/list.m3u')
  assert.equal(ch.length, 6)
  const v = ch.find((c) => c.name.startsWith('IRIB Varzesh'))
  assert.deepEqual(v.urls, ['https://example.com/varzesh.m3u8', 'https://backup.example.com/varzesh.m3u8'])
  const mbc = ch.find((c) => c.tvgId === 'MBCPremium.ae')
  assert.equal(mbc.name, 'MBC Premium, Max')
  assert.equal(mbc.urls[0], 'https://lists.example.com/a/relative/stream.m3u8')
})

test('classifies country, category, language, quality', () => {
  const ch = parseM3U(sample)
  const by = (n) => classify(ch.find((c) => c.name.startsWith(n)), 'p1')
  const v = by('IRIB Varzesh')
  assert.equal(v.country, 'IR'); assert.equal(v.countryName, 'Iran')
  assert.deepEqual(v.cats, ['Sports']); assert.equal(v.lang, 'Persian'); assert.equal(v.quality, 'FHD')
  assert.equal(by('TOLOnews').country, 'AF')
  assert.deepEqual(by('TOLOnews').cats, ['News'])
  assert.equal(by('شبکه').lang, 'Persian')
  assert.deepEqual(by('MBC Premium').cats, ['Movies']) // "Premium" is not Adult anymore
  assert.equal(isAdult(ch.find((c) => c.name === 'Hot Adult')), true)
})

test('import keeps channel numbers stable and skips adult', () => {
  const state = { playlists: [], channels: [], vip: [], hidden: [] }
  const pl = { id: 'p1', url: 'https://lists.example.com/a/list.m3u' }
  const r = applyPlaylist(state, pl, sample)
  assert.equal(r.skippedAdult, 1)
  assert.equal(state.channels.length, 5)
  const varzesh = state.channels.find((c) => c.name.startsWith('IRIB'))
  state.vip.push(varzesh.id)
  applyPlaylist(state, pl, sample) // refresh
  assert.equal(state.channels.find((c) => c.id === varzesh.id).num, varzesh.num)
  assert.deepEqual(state.vip, [varzesh.id])
  removePlaylist(state, 'p1')
  assert.equal(state.channels.length, 0); assert.deepEqual(state.vip, [])
})

test('classifier is fast on 15k channels', () => {
  const lines = ['#EXTM3U']
  for (let i = 0; i < 15000; i++) lines.push(`#EXTINF:-1 tvg-id="Ch${i}.de" group-title="General;News",Channel ${i} HD`, `https://e.com/${i}.m3u8`)
  const t = Date.now()
  const state = { playlists: [], channels: [], vip: [], hidden: [] }
  applyPlaylist(state, { id: 'big', url: 'https://e.com/l.m3u' }, lines.join('\n'))
  assert.equal(state.channels.length, 15000)
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t}ms`)
})
