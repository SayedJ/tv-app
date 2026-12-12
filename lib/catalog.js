// Playlist import and catalog shaping, shared by the API routes.

import { parseM3U } from './m3u.js'
import { classify, isAdult } from './classify.js'

const MAX_CHANNELS = 20000

export async function fetchPlaylist(url) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 25_000)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20', Accept: '*/*' }
    })
    if (!res.ok) throw new Error(`The playlist server answered ${res.status}. Check the URL.`)
    const text = await res.text()
    if (!text.includes('#EXTINF')) throw new Error('That URL is not an M3U playlist (no #EXTINF entries found).')
    return text
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The playlist took longer than 25 seconds to download.')
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// Replaces one playlist's channels inside state. Keeps channel numbers stable.
export function applyPlaylist(state, playlist, text) {
  const parsed = parseM3U(text, playlist.url)
  let skippedAdult = 0

  const incoming = []
  for (const raw of parsed) {
    if (isAdult(raw)) { skippedAdult++; continue }
    incoming.push(classify(raw, playlist.id))
  }

  const numbers = new Map(state.channels.map((c) => [c.id, c.num]))
  let maxNum = state.channels.reduce((m, c) => Math.max(m, c.num || 0), 0)

  // Keep channels from other playlists; drop this playlist's old ones.
  const others = state.channels.filter((c) => c.pl !== playlist.id)
  const byId = new Map(others.map((c) => [c.id, c]))

  for (const ch of incoming) {
    const existing = byId.get(ch.id)
    if (existing) {
      // Same channel in two playlists -> extra backup URLs
      for (const u of ch.urls) if (!existing.urls.includes(u)) existing.urls.push(u)
      continue
    }
    ch.num = numbers.get(ch.id) || ++maxNum
    byId.set(ch.id, ch)
  }

  const channels = [...byId.values()]
  if (channels.length > MAX_CHANNELS) {
    throw new Error(`That would make ${channels.length.toLocaleString()} channels. The limit is ${MAX_CHANNELS.toLocaleString()}.`)
  }

  channels.sort((a, b) => a.num - b.num)
  state.channels = channels
  playlist.count = incoming.length
  playlist.updatedAt = Date.now()

  // VIP / hidden ids for channels that no longer exist are cleaned up
  const ids = new Set(channels.map((c) => c.id))
  state.vip = state.vip.filter((id) => ids.has(id))
  state.hidden = state.hidden.filter((id) => ids.has(id))

  return { added: incoming.length, skippedAdult }
}

export function removePlaylist(state, playlistId) {
  state.playlists = state.playlists.filter((p) => p.id !== playlistId)
  state.channels = state.channels.filter((c) => c.pl !== playlistId)
  const ids = new Set(state.channels.map((c) => c.id))
  state.vip = state.vip.filter((id) => ids.has(id))
  state.hidden = state.hidden.filter((id) => ids.has(id))
}

// What the browser receives for one channel. `st` = [code, bestUrlIndex].
export function toPublic(ch, status, isVip) {
  const s = status.s[ch.id]
  return {
    id: ch.id,
    num: ch.num,
    name: ch.name,
    logo: ch.logo,
    cats: ch.cats,
    country: ch.country,
    countryName: ch.countryName,
    lang: ch.lang,
    league: ch.league,
    quality: ch.quality,
    urls: ch.urls,
    vip: isVip,
    st: s ? [s[0], s[1]] : [0, 0]
  }
}
