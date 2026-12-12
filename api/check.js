// Checks a batch of channels inside one function run (about 50 seconds).
// GET  — Vercel's daily cron (Authorization: Bearer CRON_SECRET)
// POST — admin "Check now" button, optional {ids: [...]} to check specific channels

import { readState, readStatus, mergeStatus } from '../lib/store.js'
import { checkMany, pickStalest } from '../lib/health.js'
import { send, fail, isAdmin, isChecker, readBody, requireMethod } from '../lib/http.js'

export const config = { maxDuration: 60 }

export default async function handler(req, res) {
  if (!requireMethod(req, res, 'GET', 'POST')) return
  if (!isAdmin(req) && !isChecker(req)) return fail(res, 401, 'Not allowed.')

  try {
    const started = Date.now()
    const [state, status] = await Promise.all([readState(true), readStatus(true)])
    const body = req.method === 'POST' ? await readBody(req) : {}

    const targets = Array.isArray(body.ids) && body.ids.length
      ? state.channels.filter((c) => body.ids.includes(c.id))
      : pickStalest(state.channels, status, 400)

    const origin = `https://${req.headers['x-forwarded-host'] || req.headers.host}`
    const results = await checkMany(targets, {
      concurrency: 48,
      timeoutMs: 6000,
      origin,
      deadline: started + 48_000
    })

    await mergeStatus(results)
    const codes = Object.values(results).map((r) => r[0])
    send(res, 200, {
      checked: codes.length,
      ok: codes.filter((c) => c === 1).length,
      blocked: codes.filter((c) => c === 2).length,
      down: codes.filter((c) => c === 3).length,
      results
    })
  } catch (err) {
    console.error(err)
    fail(res, 500, 'The check failed to run.')
  }
}
