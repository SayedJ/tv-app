// Shared app data in private Vercel Blob storage.
//   state.json  -> playlists, all channels (incl. VIP), VIP ids, hidden ids, VIP code
//   status.json -> health-check results per channel
// Reads are cached in memory for a short time so warm functions don't
// hit storage on every request.

import { get, put } from '@vercel/blob'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'

// Local development: set LOCAL_DATA_DIR to keep data in plain files instead of Blob.
const LOCAL = process.env.LOCAL_DATA_DIR

const STATE = 'tv/state.json'
const STATUS = 'tv/status.json'
const CACHE_MS = 30_000

const EMPTY_STATE = { playlists: [], channels: [], vip: [], hidden: [], vipCode: '', updatedAt: 0 }
const EMPTY_STATUS = { checkedAt: 0, s: {} }

const memory = new Map()

async function readJson(pathname, fallback, fresh = false) {
  const hit = memory.get(pathname)
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value

  let value = fallback
  if (LOCAL) {
    try { value = JSON.parse(await readFile(join(LOCAL, pathname), 'utf8')) } catch { /* not created yet */ }
    memory.set(pathname, { value, at: Date.now() })
    return value
  }
  try {
    const res = await get(pathname, { access: 'private', useCache: !fresh })
    if (res && res.statusCode === 200) {
      value = await new Response(res.stream).json()
    }
  } catch (err) {
    // A missing blob throws in some SDK versions; treat it as empty.
    if (!/not found/i.test(String(err?.message))) throw err
  }
  memory.set(pathname, { value, at: Date.now() })
  return value
}

async function writeJson(pathname, value) {
  if (LOCAL) {
    const file = join(LOCAL, pathname)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(value))
    memory.set(pathname, { value, at: Date.now() })
    return
  }
  await put(pathname, JSON.stringify(value), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
    cacheControlMaxAge: 60
  })
  memory.set(pathname, { value, at: Date.now() })
}

export const readState = (fresh) => readJson(STATE, structuredClone(EMPTY_STATE), fresh)
export const readStatus = (fresh) => readJson(STATUS, structuredClone(EMPTY_STATUS), fresh)

export async function writeState(state) {
  state.updatedAt = Date.now()
  await writeJson(STATE, state)
}

export async function writeStatus(status) {
  await writeJson(STATUS, status)
}

// Read-modify-write helpers. Always read fresh before changing.
export async function updateState(fn) {
  const state = await readState(true)
  const result = await fn(state)
  await writeState(state)
  return result
}

// Admin-only private playlists, kept apart from the public list and the checker.
const PRIVATE = 'tv/private.json'
export const readPrivate = (fresh) => readJson(PRIVATE, { playlists: [], channels: [] }, fresh)
export const writePrivate = (value) => writeJson(PRIVATE, value)

// Relay data usage for the current month: { month: 'YYYY-MM', bytes }
const USAGE = 'tv/usage.json'
export const readUsage = (fresh) => readJson(USAGE, { month: '', bytes: 0 }, fresh)
export const writeUsage = (usage) => writeJson(USAGE, usage)

export async function mergeStatus(results) {
  const status = await readStatus(true)
  Object.assign(status.s, results)
  status.checkedAt = Date.now()
  // Drop results for channels that no longer exist is done by callers that know the ids.
  await writeStatus(status)
  return status
}
