// Admin only.
// GET  /api/admin                  -> checks the password; returns every channel + stats
// POST /api/admin {action, id}     -> action: 'hide' | 'show' | 'relay-on' | 'relay-off'

import { readState, readStatus, updateState } from '../lib/store.js'
import { send, fail, isAdmin, readBody, requireMethod } from '../lib/http.js'
import { currentUsage, limitBytes } from '../lib/relay.js'

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET', 'POST')) return
  if (!process.env.ADMIN_PASSWORD) return fail(res, 503, 'ADMIN_PASSWORD is not set on the server.')
  if (!isAdmin(req)) return fail(res, 401, 'Wrong admin password.')

  try {
    if (req.method === 'POST') {
      const { action, id } = await readBody(req)
      if (action === 'relay-on' || action === 'relay-off') {
        await updateState((state) => { state.relayEnabled = action === 'relay-on' })
        return send(res, 200, { ok: true })
      }
      if (!['hide', 'show'].includes(action) || !id) return fail(res, 400, 'Unknown action.')
      await updateState((state) => {
        const set = new Set(state.hidden)
        action === 'hide' ? set.add(id) : set.delete(id)
        state.hidden = [...set]
      })
      return send(res, 200, { ok: true })
    }

    const [state, status, usage] = await Promise.all([readState(true), readStatus(true), currentUsage(true)])
    const vip = new Set(state.vip)
    const hidden = new Set(state.hidden)
    const counts = { ok: 0, blocked: 0, down: 0, unknown: 0 }

    const channels = state.channels.map((c) => {
      const s = status.s[c.id]
      const code = s ? s[0] : 0
      counts[['unknown', 'ok', 'blocked', 'down'][code]]++
      return {
        id: c.id, num: c.num, name: c.name, logo: c.logo, cats: c.cats,
        countryName: c.countryName, pl: c.pl, vip: vip.has(c.id), hidden: hidden.has(c.id),
        code, ms: s ? s[2] : 0, checkedAt: s ? s[3] : 0, urls: c.urls.length
      }
    })

    send(
      res,
      200,
      {
        stats: { total: channels.length, vip: vip.size, hidden: hidden.size, ...counts },
        checkedAt: status.checkedAt,
        vipCode: state.vipCode || process.env.VIP_CODE || '',
        relay: { enabled: state.relayEnabled !== false, usedBytes: usage.bytes, limitBytes: limitBytes() },
        playlists: state.playlists,
        channels
      },
      { gzip: true }
    )
  } catch (err) {
    console.error(err)
    fail(res, 500, 'Could not load admin data.')
  }
}
