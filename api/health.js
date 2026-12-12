// Used by the hourly GitHub Action (header x-check-secret).
// GET  /api/health          -> every channel's id + URLs to test
// POST /api/health {results} -> save results in one write, prune removed channels

import { readState, readStatus, writeStatus } from '../lib/store.js'
import { send, fail, isChecker, isAdmin, readBody, requireMethod } from '../lib/http.js'

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET', 'POST')) return
  if (!isChecker(req) && !isAdmin(req)) return fail(res, 401, 'Not allowed.')

  try {
    const state = await readState(true)

    if (req.method === 'GET') {
      const channels = state.channels.map((c) => ({ id: c.id, urls: c.urls }))
      return send(res, 200, { channels }, { gzip: true })
    }

    const { results } = await readBody(req)
    if (!results || typeof results !== 'object') return fail(res, 400, 'Missing results.')

    const ids = new Set(state.channels.map((c) => c.id))
    const status = await readStatus(true)
    for (const [id, r] of Object.entries(results)) {
      if (ids.has(id) && Array.isArray(r) && r.length === 4) status.s[id] = r
    }
    for (const id of Object.keys(status.s)) if (!ids.has(id)) delete status.s[id]
    status.checkedAt = Date.now()
    await writeStatus(status)

    send(res, 200, { saved: Object.keys(results).length, total: ids.size })
  } catch (err) {
    console.error(err)
    fail(res, 500, 'Could not save check results.')
  }
}
