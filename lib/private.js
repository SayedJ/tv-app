// Private playlists: only the admin sees them, the hourly check never opens
// them, and they play through the relay. Built for personal subscriptions
// that allow one device at a time.
//
// Xtream Codes links (get.php?username=..&password=..) are read through the
// panel's player_api so only live channels come in (no movies or series).

import { parseM3U, detectQuality, slug } from './m3u.js'
import { classify } from './classify.js'

const MAX = 30000
const UA = 'VLC/3.0.20 LibVLC/3.0.20'

async function get(url, ms = 25_000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': UA, Accept: '*/*' } })
    if (!res.ok) throw new Error(`The playlist server answered ${res.status}. The login may have expired.`)
    return await res.text()
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The playlist server took too long to answer.')
    if (/fetch failed/i.test(err.message)) throw new Error('Could not reach the playlist server.')
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export function xtreamFrom(url) {
  try {
    const u = new URL(url)
    const user = u.searchParams.get('username')
    const pass = u.searchParams.get('password')
    if (!user || !pass) return null
    const base = u.origin + u.pathname.replace(/\/[^/]*$/, '')
    return { base, user, pass }
  } catch { return null }
}

async function fromXtream({ base, user, pass }) {
  const api = `${base}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}`
  const [catsText, streamsText] = await Promise.all([get(`${api}&action=get_live_categories`), get(`${api}&action=get_live_streams`)])
  let cats, streams
  try { cats = JSON.parse(catsText); streams = JSON.parse(streamsText) } catch { throw new Error('The panel did not return a channel list.') }
  if (!Array.isArray(streams)) throw new Error('The panel refused the login. The trial may have ended.')
  const groups = Object.fromEntries((Array.isArray(cats) ? cats : []).map((c) => [String(c.category_id), c.category_name]))
  const u = encodeURIComponent(user)
  const p = encodeURIComponent(pass)
  return streams.map((s) => ({
    name: String(s.name || 'Untitled').trim(),
    logo: s.stream_icon || '',
    group: groups[String(s.category_id)] || 'Other',
    tvgId: s.epg_channel_id || '',
    sid: s.stream_id,
    country: '',
    language: '',
    urls: [`${base}/live/${u}/${p}/${s.stream_id}.m3u8`]
  }))
}

async function fromM3U(url) {
  const u = new URL(url)
  if (u.searchParams.get('output') === 'ts') u.searchParams.set('output', 'm3u8') // browsers need HLS
  const text = await get(u.href, 50_000)
  if (!text.includes('#EXTINF')) throw new Error('That link did not return an M3U playlist.')
  return parseM3U(text, u.href)
    .filter((c) => !/\/(movie|series)\//i.test(c.urls[0]))
    .map((c) => ({ ...c, group: c.group || 'Other' }))
}

export async function loadPrivatePlaylist(url) {
  const x = xtreamFrom(url)
  let raw = null
  if (x) {
    try { raw = await fromXtream(x) } catch (err) { if (/refused|ended/.test(err.message)) throw err }
  }
  if (!raw) raw = await fromM3U(url)
  if (!raw.length) throw new Error('No live channels found in that playlist.')
  if (raw.length > MAX) raw = raw.slice(0, MAX)
  return raw
}

export function toPrivateChannels(raw, playlistId) {
  return raw.map((r, i) => {
    const c = classify(r, playlistId)
    return {
      ...c,
      id: `p-${c.id}`,
      num: i + 1,
      cats: [r.group.replace(/\s+/g, ' ').trim() || 'Other'],
      quality: c.quality || detectQuality(r.group),
      sid: r.sid ?? (Number((r.urls[0].match(/\/live\/[^/]+\/[^/]+\/(\d+)\./) || [])[1]) || undefined),
      priv: true
    }
  })
}

export const privateId = () => `pp_${slug(Date.now().toString(36))}${Math.random().toString(36).slice(2, 6)}`

// ── Xtream Codes API (movies, series, TV guide) ─────────────────────

export function xtreamLink(server, user, pass) {
  let base = String(server || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base)) base = `http://${base}`
  const u = new URL(base) // throws on nonsense
  return `${u.origin}/get.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&type=m3u_plus&output=ts`
}

export async function xtreamCall(playlist, params) {
  const x = xtreamFrom(playlist.url)
  if (!x) throw new Error('This private playlist is not an Xtream Codes login.')
  const q = new URLSearchParams({ username: x.user, password: x.pass, ...params })
  const text = await get(`${x.base}/player_api.php?${q}`, 25_000)
  try { return { x, data: JSON.parse(text) } } catch { throw new Error('The panel did not answer with data.') }
}

// Xtream sends guide titles base64-encoded
export const b64 = (s) => {
  if (!s) return ''
  try { return Buffer.from(String(s), 'base64').toString('utf8') } catch { return String(s) }
}
