// M3U / M3U8 playlist parser (extended format).
// Returns plain channel records; classification happens in classify.js.

const attr = (line, name) => {
  const quoted = line.match(new RegExp(`${name}="([^"]*)"`, 'i'))
  if (quoted) return quoted[1].trim()
  const bare = line.match(new RegExp(`${name}=([^\\s,"]+)`, 'i'))
  return bare ? bare[1].trim() : ''
}

// Name is the text after the first comma that sits outside quotes.
const nameFrom = (line) => {
  let inQuote = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') inQuote = !inQuote
    else if (ch === ',' && !inQuote) return line.slice(i + 1).trim()
  }
  return ''
}

export const slug = (text) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'channel'

export function detectQuality(name) {
  if (/\b(4k|uhd|2160p)\b/i.test(name)) return '4K'
  if (/\b(fhd|full ?hd|1080[pi]?)\b/i.test(name)) return 'FHD'
  if (/\b(hd|720p)\b/i.test(name)) return 'HD'
  if (/\b(sd|576[pi]?|480p|360p)\b/i.test(name)) return 'SD'
  return ''
}

export function parseM3U(text, baseUrl = '') {
  const lines = text.replace(/\r/g, '').split('\n')
  const channels = []
  let current = null

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue

    if (line.startsWith('#EXTINF')) {
      const name = nameFrom(line) || attr(line, 'tvg-name') || 'Untitled'
      current = {
        name: name.replace(/\s+/g, ' '),
        logo: attr(line, 'tvg-logo'),
        group: attr(line, 'group-title'),
        tvgId: attr(line, 'tvg-id'),
        country: attr(line, 'tvg-country'),
        language: attr(line, 'tvg-language'),
        urls: []
      }
      continue
    }

    if (line.startsWith('#')) continue // other directives (#EXTVLCOPT, #EXTGRP, ...)
    if (!current) continue

    let url = line
    if (!/^[a-z]+:\/\//i.test(url) && baseUrl) {
      try { url = new URL(url, baseUrl).href } catch { continue }
    }
    current.urls.push(url)
    channels.push(current)
    current = null
  }

  return mergeDuplicates(channels)
}

// Same name + same tvg-id -> one channel with backup URLs.
export function mergeDuplicates(channels) {
  const byKey = new Map()
  for (const ch of channels) {
    const key = `${ch.name.toLowerCase()}|${ch.tvgId.toLowerCase()}`
    const existing = byKey.get(key)
    if (existing) {
      for (const u of ch.urls) if (!existing.urls.includes(u)) existing.urls.push(u)
      if (!existing.logo && ch.logo) existing.logo = ch.logo
    } else {
      byKey.set(key, { ...ch, urls: [...ch.urls] })
    }
  }
  return [...byKey.values()]
}
