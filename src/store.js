// App state. Channels come from the server; profiles, favorites,
// history and the VIP code stay in this browser.

import { create } from 'zustand'
import { api } from './api'

const KEY = 'tv.v2'
const COLORS = ['#38C3B0', '#E2B24F', '#EE8A6B', '#8FB3FF', '#C59BF2', '#7FD18B']

const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || null } catch { return null }
}
const saved = load() || {}
const firstProfile = { id: 'p_default', name: 'Me', color: COLORS[0] }

const persist = (s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      profiles: s.profiles, activeId: s.activeId, favorites: s.favorites,
      history: s.history, vipCode: s.vipCode, showAll: s.showAll
    }))
  } catch { /* storage full or blocked: keep working in memory */ }
}

export const useStore = create((set, get) => ({
  // server data
  channels: [],
  byId: {},
  checkedAt: 0,
  vipCount: 0,
  relayOn: false,
  privPlaylists: [],
  status: 'idle', // idle | loading | ready | error
  error: '',

  // local data
  profiles: saved.profiles?.length ? saved.profiles : [firstProfile],
  activeId: saved.activeId || firstProfile.id,
  favorites: saved.favorites || {},
  history: saved.history || {},
  vipCode: saved.vipCode || '',
  vipUnlocked: false,
  showAll: saved.showAll || false,
  adminKey: sessionStorage.getItem('tv.admin') || '',

  toastText: '',
  toast: (text) => {
    set({ toastText: text })
    clearTimeout(get()._toastTimer)
    set({ _toastTimer: setTimeout(() => set({ toastText: '' }), 2400) })
  },

  load: async (bust = false) => {
    set({ status: get().channels.length ? 'ready' : 'loading', error: '' })
    try {
      const data = await api.catalog(bust)
      let list = data.channels
      let vipUnlocked = false
      const code = get().vipCode
      if (code && data.vipCount > 0) {
        try {
          const vip = await api.vipChannels(code)
          list = [...list, ...vip.channels]
          vipUnlocked = true
        } catch { /* wrong or changed code: show public channels only */ }
      }
      // Admin only: private playlist channels, kept out of normal lists
      const key = get().adminKey
      if (key) {
        try {
          const priv = await api.privateList(key)
          list = [...list, ...priv.channels.map((c) => ({ ...c, priv: true, vip: false, st: [0, 0] }))]
          set({ privPlaylists: priv.playlists })
        } catch { set({ privPlaylists: [] }) /* wrong or old password: public channels only */ }
      } else {
        set({ privPlaylists: [] })
      }
      list.sort((a, b) => (a.priv ? 1 : 0) - (b.priv ? 1 : 0) || a.num - b.num)
      set({
        channels: list,
        byId: Object.fromEntries(list.map((c) => [c.id, c])),
        checkedAt: data.checkedAt,
        vipCount: data.vipCount,
        relayOn: Boolean(data.relay),
        vipUnlocked,
        status: 'ready'
      })
    } catch (err) {
      set({ status: 'error', error: err.message })
    }
  },

  unlockVip: async (code) => {
    const vip = await api.vipChannels(code) // throws on a wrong code
    set({ vipCode: code })
    persist(get())
    await get().load()
    return vip.channels.length
  },
  lockVip: () => {
    set({ vipCode: '' })
    persist(get())
    get().load()
  },

  setShowAll: (v) => { set({ showAll: v }); persist(get()) },

  setAdminKey: (key) => {
    key ? sessionStorage.setItem('tv.admin', key) : sessionStorage.removeItem('tv.admin')
    set({ adminKey: key })
    get().load(true)
  },

  // profiles
  activeProfile: () => get().profiles.find((p) => p.id === get().activeId) || get().profiles[0],
  switchProfile: (id) => { set({ activeId: id }); persist(get()) },
  addProfile: (name) => {
    const p = { id: `p_${Date.now().toString(36)}`, name, color: COLORS[get().profiles.length % COLORS.length] }
    set({ profiles: [...get().profiles, p], activeId: p.id })
    persist(get())
    return p
  },
  renameProfile: (id, name) => {
    set({ profiles: get().profiles.map((p) => (p.id === id ? { ...p, name } : p)) })
    persist(get())
  },
  removeProfile: (id) => {
    const profiles = get().profiles.filter((p) => p.id !== id)
    if (!profiles.length) return
    const { [id]: _f, ...favorites } = get().favorites
    const { [id]: _h, ...history } = get().history
    set({ profiles, favorites, history, activeId: get().activeId === id ? profiles[0].id : get().activeId })
    persist(get())
  },

  // favorites & history (per profile)
  favIds: () => get().favorites[get().activeId] || [],
  isFav: (id) => (get().favorites[get().activeId] || []).includes(id),
  toggleFav: (id) => {
    const pid = get().activeId
    const list = get().favorites[pid] || []
    const next = list.includes(id) ? list.filter((x) => x !== id) : [id, ...list]
    set({ favorites: { ...get().favorites, [pid]: next } })
    persist(get())
    return next.includes(id)
  },
  recentIds: () => (get().history[get().activeId] || []).map((h) => h.id),
  pushHistory: (id) => {
    const pid = get().activeId
    const list = (get().history[pid] || []).filter((h) => h.id !== id)
    set({ history: { ...get().history, [pid]: [{ id, t: Date.now() }, ...list].slice(0, 50) } })
    persist(get())
  },
  clearHistory: () => {
    set({ history: { ...get().history, [get().activeId]: [] } })
    persist(get())
  }
}))

// Status codes from the server: 0 not checked, 1 works, 2 needs relay / VLC, 3 offline
export const playable = (ch) =>
  ch.st[0] === 1 || ch.st[0] === 0 || (ch.st[0] === 2 && useStore.getState().relayOn)
export const visibleFor = (showAll) => (ch) => !ch.priv && (showAll || playable(ch))

const STATUS = ['Not checked yet', 'Working', 'Plays in VLC only', 'Offline']
export const statusText = (code) =>
  code === 2 && useStore.getState().relayOn ? 'Works via relay' : STATUS[code]
// kept for places that index by code
export const STATUS_TEXT = new Proxy(STATUS, { get: (arr, k) => (/^\d+$/.test(k) ? statusText(Number(k)) : arr[k]) })

export function countBy(channels, key) {
  const map = new Map()
  for (const ch of channels) {
    const values = Array.isArray(ch[key]) ? ch[key] : [ch[key]]
    for (const v of values) if (v) map.set(v, (map.get(v) || 0) + 1)
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1])
}

export const flag = (code) =>
  code && /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : '🌐'

export const pad = (n) => String(n ?? 0).padStart(3, '0')

export function timeAgo(ms) {
  if (!ms) return 'never'
  const min = Math.round((Date.now() - ms) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}
