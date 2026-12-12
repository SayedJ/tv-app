// GET /api/catalog -> every visible, non-VIP channel with its health status.
// Public and cached at the edge for a minute. VIP channels come from /api/vip.

import { readState, readStatus } from '../lib/store.js'
import { toPublic } from '../lib/catalog.js'
import { send, fail, requireMethod } from '../lib/http.js'

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET')) return
  try {
    const [state, status] = await Promise.all([readState(), readStatus()])
    const vip = new Set(state.vip)
    const hidden = new Set(state.hidden)

    const channels = state.channels
      .filter((c) => !vip.has(c.id) && !hidden.has(c.id))
      .map((c) => toPublic(c, status, false))

    send(
      res,
      200,
      {
        updatedAt: state.updatedAt,
        checkedAt: status.checkedAt,
        vipCount: vip.size,
        channels
      },
      { cache: 'public, s-maxage=60, stale-while-revalidate=600', gzip: true }
    )
  } catch (err) {
    console.error(err)
    fail(res, 500, 'Could not load the channel list. Try again in a minute.')
  }
}
