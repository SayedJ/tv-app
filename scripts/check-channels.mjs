// Hourly channel check, run by GitHub Actions (see .github/workflows/check-channels.yml).
// 1. Downloads every channel's URLs from the app
// 2. Tests them (40 at a time, 8 s timeout each)
// 3. Sends all results back in a single request
//
// Run locally: APP_URL=https://your-app.vercel.app CHECK_SECRET=... node scripts/check-channels.mjs

import { checkMany } from '../lib/health.js'

const APP_URL = (process.env.APP_URL || '').replace(/\/$/, '')
const SECRET = process.env.CHECK_SECRET

if (!APP_URL || !SECRET) {
  // Not set up yet: skip quietly instead of failing (and emailing) every hour.
  console.log('::warning::Skipped — add the APP_URL variable and CHECK_SECRET secret in the repo settings (see README).')
  process.exit(0)
}

const headers = { 'x-check-secret': SECRET, 'content-type': 'application/json' }

const listRes = await fetch(`${APP_URL}/api/health`, { headers })
if (!listRes.ok) {
  console.error(`Could not load channels: ${listRes.status} ${await listRes.text()}`)
  process.exit(1)
}
const { channels } = await listRes.json()
console.log(`Checking ${channels.length} channels…`)

const started = Date.now()
const results = await checkMany(channels, {
  concurrency: 40,
  timeoutMs: 8000,
  origin: APP_URL,
  deadline: started + 40 * 60 * 1000 // stay well inside the 1 hour schedule
})

const tally = { ok: 0, blocked: 0, down: 0 }
for (const r of Object.values(results)) tally[['', 'ok', 'blocked', 'down'][r[0]]]++
console.log(`Done in ${Math.round((Date.now() - started) / 1000)}s —`, tally)

const saveRes = await fetch(`${APP_URL}/api/health`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ results })
})
if (!saveRes.ok) {
  console.error(`Could not save results: ${saveRes.status} ${await saveRes.text()}`)
  process.exit(1)
}
console.log('Saved.', await saveRes.json())
