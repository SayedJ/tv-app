// Admin only. Movies, series and TV guide from a private Xtream Codes playlist.
// GET /api/xtream?pl=<playlist>&do=<what>[&cat=..][&id=..]
//   vod-cats | vod (cat) | movie (id) | series-cats | series (cat) | show (id) | epg (ch = private channel id)
// Playback links are signed relay links, so the login never reaches the page in plain form.

import { readPrivate } from '../lib/store.js'
import { xtreamCall, b64 } from '../lib/private.js'
import { relayLink } from '../lib/relay.js'
import { send, fail, isAdmin, requireMethod } from '../lib/http.js'

export const config = { maxDuration: 30 }

// http images would be blocked on our https page, so they go through the relay
const img = (u) => (!u ? '' : /^https:/i.test(u) ? u : /^http:/i.test(u) ? relayLink(u) : '')
const year = (s) => (String(s || '').match(/(19|20)\d{2}/) || [''])[0]
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0 }
const fileUrl = (x, kind, id, ext) =>
  `${x.base}/${kind}/${encodeURIComponent(x.user)}/${encodeURIComponent(x.pass)}/${id}.${ext || 'mp4'}`

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET')) return
  if (!isAdmin(req)) return fail(res, 401, 'Admin password required.')

  const q = new URL(req.url, 'http://x').searchParams
  const what = q.get('do')
  const cat = q.get('cat')
  const id = q.get('id')

  try {
    const data = await readPrivate()
    const playlist = data.playlists.find((p) => p.id === q.get('pl')) || (what === 'epg' && data.playlists.find((p) => p.id === data.channels.find((c) => c.id === q.get('ch'))?.pl))
    if (!playlist) return fail(res, 404, 'Private playlist not found.')
    const cache = { cache: 'private, max-age=300', gzip: true }

    if (what === 'vod-cats' || what === 'series-cats') {
      const { data: d } = await xtreamCall(playlist, { action: what === 'vod-cats' ? 'get_vod_categories' : 'get_series_categories' })
      return send(res, 200, { cats: (Array.isArray(d) ? d : []).map((c) => ({ id: String(c.category_id), name: c.category_name })) }, cache)
    }

    if (what === 'vod') {
      const { data: d } = await xtreamCall(playlist, { action: 'get_vod_streams', ...(cat ? { category_id: cat } : {}) })
      const items = (Array.isArray(d) ? d : []).map((m) => ({
        id: m.stream_id, name: String(m.name || '').trim(), poster: img(m.stream_icon), rating: num(m.rating),
        year: year(m.name) || year(m.added && new Date(m.added * 1000).getFullYear()), cat: String(m.category_id), ext: m.container_extension
      }))
      return send(res, 200, { items }, cache)
    }

    if (what === 'series') {
      const { data: d } = await xtreamCall(playlist, { action: 'get_series', ...(cat ? { category_id: cat } : {}) })
      const items = (Array.isArray(d) ? d : []).map((s) => ({
        id: s.series_id, name: String(s.name || '').trim(), poster: img(s.cover), rating: num(s.rating),
        year: year(s.releaseDate || s.release_date), cat: String(s.category_id)
      }))
      return send(res, 200, { items }, cache)
    }

    if (what === 'movie') {
      const { x, data: d } = await xtreamCall(playlist, { action: 'get_vod_info', vod_id: id })
      const info = d?.info || {}
      const m = d?.movie_data || {}
      const ext = m.container_extension || 'mp4'
      return send(res, 200, {
        name: m.name || info.name || '', plot: info.plot || info.description || '', poster: img(info.movie_image || info.cover_big),
        backdrop: img((info.backdrop_path || [])[0]), genre: info.genre || '', year: year(info.releasedate || info.release_date),
        duration: info.duration || '', rating: num(info.rating), cast: info.cast || '', director: info.director || '',
        ext, play: relayLink(fileUrl(x, 'movie', m.stream_id || id, ext))
      }, cache)
    }

    if (what === 'show') {
      const { x, data: d } = await xtreamCall(playlist, { action: 'get_series_info', series_id: id })
      const info = d?.info || {}
      const eps = d?.episodes || {}
      const seasons = Object.keys(eps).sort((a, b) => Number(a) - Number(b)).map((n) => ({
        n: Number(n),
        episodes: (eps[n] || []).map((e) => ({
          id: e.id, num: Number(e.episode_num) || 0, title: e.title || `Episode ${e.episode_num}`,
          plot: e.info?.plot || '', duration: e.info?.duration || '', still: img(e.info?.movie_image), ext: e.container_extension || 'mp4',
          play: relayLink(fileUrl(x, 'series', e.id, e.container_extension))
        }))
      }))
      return send(res, 200, {
        name: info.name || '', plot: info.plot || '', poster: img(info.cover), backdrop: img((info.backdrop_path || [])[0]),
        genre: info.genre || '', year: year(info.releaseDate || info.release_date), rating: num(info.rating), cast: info.cast || '', seasons
      }, cache)
    }

    if (what === 'epg') {
      const ch = data.channels.find((c) => c.id === q.get('ch'))
      if (!ch?.sid) return send(res, 200, { items: [] })
      const { data: d } = await xtreamCall(playlist, { action: 'get_short_epg', stream_id: ch.sid, limit: 6 })
      const now = Date.now() / 1000
      const items = (d?.epg_listings || [])
        .map((e) => ({ title: b64(e.title), desc: b64(e.description), start: Number(e.start_timestamp), end: Number(e.stop_timestamp) }))
        .filter((e) => e.title && e.end > now)
        .slice(0, 5)
      return send(res, 200, { items }, { cache: 'private, max-age=60' })
    }

    fail(res, 400, 'Unknown request.')
  } catch (err) {
    console.error(err.message)
    fail(res, 502, err.message || 'The panel did not answer.')
  }
}
