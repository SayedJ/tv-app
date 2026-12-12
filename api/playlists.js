// Admin only.
// GET    /api/playlists          -> list playlists
// POST   /api/playlists {url,name} -> import a playlist
// PATCH  /api/playlists {id}     -> re-download a playlist
// DELETE /api/playlists?id=...   -> remove a playlist and its channels

import { readState, updateState } from '../lib/store.js'
import { fetchPlaylist, applyPlaylist, removePlaylist } from '../lib/catalog.js'
import { send, fail, isAdmin, readBody, requireMethod } from '../lib/http.js'

const newId = () => `pl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET', 'POST', 'PATCH', 'DELETE')) return
  if (!isAdmin(req)) return fail(res, 401, 'Admin password required.')

  try {
    if (req.method === 'GET') {
      const state = await readState(true)
      return send(res, 200, { playlists: state.playlists })
    }

    if (req.method === 'DELETE') {
      const id = new URL(req.url, 'http://x').searchParams.get('id')
      await updateState((state) => removePlaylist(state, id))
      return send(res, 200, { ok: true })
    }

    const body = await readBody(req)

    if (req.method === 'POST') {
      let url
      try { url = new URL(String(body.url || '').trim()) } catch { return fail(res, 400, 'Enter a full playlist URL starting with http:// or https://') }
      if (!/^https?:$/.test(url.protocol)) return fail(res, 400, 'Only http:// and https:// playlist URLs work.')

      const text = await fetchPlaylist(url.href)
      const result = await updateState((state) => {
        if (state.playlists.some((p) => p.url === url.href)) {
          throw Object.assign(new Error('That playlist is already added. Use Refresh instead.'), { status: 409 })
        }
        const playlist = { id: newId(), name: String(body.name || '').trim() || url.hostname, url: url.href, addedAt: Date.now() }
        const r = applyPlaylist(state, playlist, text)
        state.playlists.push(playlist)
        return { ...r, playlist, total: state.channels.length }
      })
      return send(res, 200, result)
    }

    // PATCH = refresh
    const current = (await readState(true)).playlists.find((p) => p.id === body.id)
    if (!current) return fail(res, 404, 'Playlist not found.')
    const text = await fetchPlaylist(current.url)
    const result = await updateState((state) => {
      const playlist = state.playlists.find((p) => p.id === body.id)
      return { ...applyPlaylist(state, playlist, text), playlist, total: state.channels.length }
    })
    send(res, 200, result)
  } catch (err) {
    console.error(err)
    fail(res, err.status || 400, err.message || 'Could not import that playlist.')
  }
}
