// Admin only. Private playlists that nobody else sees.
// GET    /api/private             -> playlists + channels (with signed relay links)
// POST   /api/private {url,name}  -> import (replaces any playlist with the same link)
// PATCH  /api/private {id}        -> re-download
// DELETE /api/private?id=...      -> remove

import { readPrivate, writePrivate } from '../lib/store.js'
import { loadPrivatePlaylist, toPrivateChannels, privateId, xtreamLink, xtreamFrom } from '../lib/private.js'
import { relayLink } from '../lib/relay.js'
import { send, fail, isAdmin, readBody, requireMethod } from '../lib/http.js'

export const config = { maxDuration: 60 }

// Hide the login in what we show back in the dashboard
const mask = (url) => url.replace(/(password=)[^&]+/i, '$1•••').replace(/(\/live\/[^/]+\/)[^/]+\//, '$1•••/')

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET', 'POST', 'PATCH', 'DELETE')) return
  if (!isAdmin(req)) return fail(res, 401, 'Admin password required.')

  try {
    const data = await readPrivate(true)

    if (req.method === 'GET') {
      return send(res, 200, {
        playlists: data.playlists.map((p) => ({ ...p, url: mask(p.url), xtream: Boolean(xtreamFrom(p.url)) })),
        channels: data.channels.map((c) => ({ ...c, relay: c.urls.map(relayLink) }))
      }, { gzip: true, cache: 'private, no-store' })
    }

    if (req.method === 'DELETE') {
      const id = new URL(req.url, 'http://x').searchParams.get('id')
      data.playlists = data.playlists.filter((p) => p.id !== id)
      data.channels = data.channels.filter((c) => c.pl !== id)
      await writePrivate(data)
      return send(res, 200, { ok: true })
    }

    const body = await readBody(req)
    let playlist
    if (req.method === 'PATCH') {
      playlist = data.playlists.find((p) => p.id === body.id)
      if (!playlist) return fail(res, 404, 'Playlist not found.')
    } else {
      let url
      try {
        // Either a full M3U link, or Xtream server + username + password
        const link = body.server ? xtreamLink(body.server, String(body.username || '').trim(), String(body.password || '').trim()) : String(body.url || '').trim()
        if (body.server && (!body.username || !body.password)) return fail(res, 400, 'Enter the username and password too.')
        url = new URL(link)
      } catch { return fail(res, 400, body.server ? 'That server address does not look right. It should look like http://example.com' : 'Paste the full M3U link, starting with http:// or https://') }
      playlist = data.playlists.find((p) => p.url === url.href)
      if (!playlist) {
        playlist = { id: privateId(), url: url.href, name: String(body.name || '').trim() || url.hostname, addedAt: Date.now() }
        data.playlists.push(playlist)
      }
    }

    const raw = await loadPrivatePlaylist(playlist.url)
    const channels = toPrivateChannels(raw, playlist.id)
    data.channels = [...data.channels.filter((c) => c.pl !== playlist.id), ...channels]
    playlist.count = channels.length
    playlist.updatedAt = Date.now()
    await writePrivate(data)

    const groups = new Set(channels.map((c) => c.cats[0])).size
    send(res, 200, { added: channels.length, groups, playlist: { ...playlist, url: mask(playlist.url), xtream: Boolean(xtreamFrom(playlist.url)) } })
  } catch (err) {
    console.error(err.message)
    fail(res, 400, err.message || 'Could not load that playlist.')
  }
}
