// GET  /api/vip            (header x-vip-code) -> VIP channels
// POST /api/vip  {id, vip} (admin)            -> tag / untag a channel
// PUT  /api/vip  {code}    (admin)            -> change the VIP access code

import { readState, readStatus, updateState } from '../lib/store.js'
import { toPublic } from '../lib/catalog.js'
import { send, fail, isAdmin, vipCodeMatches, readBody, requireMethod } from '../lib/http.js'

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET', 'POST', 'PUT')) return

  try {
    if (req.method === 'GET') {
      const [state, status] = await Promise.all([readState(), readStatus()])
      if (!isAdmin(req) && !vipCodeMatches(req, state)) {
        return fail(res, 401, 'That VIP code is not right.')
      }
      const vip = new Set(state.vip)
      const hidden = new Set(state.hidden)
      const channels = state.channels
        .filter((c) => vip.has(c.id) && !hidden.has(c.id))
        .map((c) => toPublic(c, status, true))
      return send(res, 200, { channels }, { cache: 'private, no-store' })
    }

    if (!isAdmin(req)) return fail(res, 401, 'Admin password required.')
    const body = await readBody(req)

    if (req.method === 'PUT') {
      const code = String(body.code || '').trim()
      if (code.length < 4) return fail(res, 400, 'Use at least 4 characters for the VIP code.')
      await updateState((state) => { state.vipCode = code })
      return send(res, 200, { ok: true })
    }

    const { id, vip } = body
    if (!id) return fail(res, 400, 'Missing channel id.')
    const count = await updateState((state) => {
      if (!state.channels.some((c) => c.id === id)) throw Object.assign(new Error('No channel with that id.'), { status: 404 })
      const set = new Set(state.vip)
      vip ? set.add(id) : set.delete(id)
      state.vip = [...set]
      return state.vip.length
    })
    send(res, 200, { ok: true, vipCount: count })
  } catch (err) {
    console.error(err)
    fail(res, err.status || 500, err.status ? err.message : 'Something went wrong saving that change.')
  }
}
