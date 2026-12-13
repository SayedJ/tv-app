import React, { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useStore, countBy, visibleFor, flag } from '../store'
import ChannelTile, { TileSkeletons } from '../components/ChannelTile'

const PAGE = 72

const matches = (ch, q) => {
  const hay = `${ch.name} ${ch.cats.join(' ')} ${ch.countryName} ${ch.country} ${ch.lang} ${ch.league} ${ch.num}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word))
}

export default function Browse() {
  const [params, setParams] = useSearchParams()
  const status = useStore((s) => s.status)
  const channels = useStore((s) => s.channels)
  const byId = useStore((s) => s.byId)
  const showAll = useStore((s) => s.showAll)
  const setShowAll = useStore((s) => s.setShowAll)
  const favIds = useStore((s) => s.favorites[s.activeId] || [])
  const recentIds = useStore((s) => (s.history[s.activeId] || []).map((h) => h.id))
  const [limit, setLimit] = useState(PAGE)
  const [sort, setSort] = useState('num')

  const view = params.get('view')
  const cat = params.get('cat')
  const country = params.get('country')
  const q = params.get('q') || ''

  useEffect(() => { setLimit(PAGE); window.scrollTo(0, 0) }, [view, cat, country])
  useEffect(() => { setLimit(PAGE) }, [q, showAll, sort])

  // Base list for the current view, before category/country chips
  const base = useMemo(() => {
    if (view === 'favorites') return favIds.map((id) => byId[id]).filter(Boolean)
    if (view === 'recent') return recentIds.map((id) => byId[id]).filter(Boolean)
    if (view === 'vip') return channels.filter((c) => c.vip)
    if (view === 'private') return channels.filter((c) => c.priv)
    return channels
  }, [view, channels, byId, favIds, recentIds])

  // Favorites/recent always show everything you saved, even if offline now
  const personal = view === 'favorites' || view === 'recent'
  const own = view === 'private'
  const pool = useMemo(() => (personal || own ? base : base.filter(visibleFor(showAll))), [base, personal, own, showAll])

  const scoped = useMemo(() => pool.filter((c) =>
    (!cat || c.cats.includes(cat)) &&
    (!country || c.country === country) &&
    (!q || matches(c, q))
  ), [pool, cat, country, q])

  const sorted = useMemo(() => {
    if (personal && sort === 'num') return scoped
    const list = [...scoped]
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name))
    else if (sort === 'working') list.sort((a, b) => (a.st[0] === 1 ? 0 : 1) - (b.st[0] === 1 ? 0 : 1) || a.num - b.num)
    else list.sort((a, b) => a.num - b.num)
    return list
  }, [scoped, sort, personal])

  // Chips: categories within the current country (and vice versa)
  const catChips = useMemo(() => countBy(pool.filter((c) => !country || c.country === country), 'cats'), [pool, country])
  const countryChips = useMemo(() => (own ? [] : countBy(pool.filter((c) => !cat || c.cats.includes(cat)), 'country').slice(0, 24)), [pool, cat, own])
  const countryName = (code) => channels.find((c) => c.country === code)?.countryName || code

  const setParam = (key, value) => {
    const next = new URLSearchParams(params)
    value ? next.set(key, value) : next.delete(key)
    setParams(next)
  }

  const title =
    view === 'favorites' ? 'Favorites'
      : view === 'recent' ? 'Recently watched'
        : view === 'vip' ? 'VIP channels'
          : view === 'private' ? (cat ? `Private · ${cat}` : 'Private playlist')
          : cat && country ? `${cat} from ${countryName(country)}`
            : cat || (country ? countryName(country) : q ? 'Search' : 'All channels')

  const fromParam = [...params.entries()].filter(([k]) => k !== 'q').map(([k, v]) => `${k}=${v}`).join('&')
  // How many matches for the current filters are hidden because they're offline / VLC-only
  const hiddenCount = useMemo(() => {
    if (personal || own || showAll) return 0
    const all = base.filter((c) =>
      (!cat || c.cats.includes(cat)) && (!country || c.country === country) && (!q || matches(c, q))
    )
    return all.length - scoped.length
  }, [personal, showAll, base, cat, country, q, scoped.length])

  if (status !== 'ready' && status !== 'error') return <main className="page"><TileSkeletons /></main>

  return (
    <main className="page">
      <div className="browse-head">
        <div>
          <h1>{title}</h1>
          <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>
            <span className="num">{sorted.length.toLocaleString()}</span> channel{sorted.length === 1 ? '' : 's'}
            {q && <> matching “{q}”</>}
          </div>
        </div>
        <div className="browse-tools">
          {!personal && !own && (
            <label className="toggle">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Show offline too
            </label>
          )}
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort channels">
            <option value="num">{personal ? 'Most recent' : 'Channel number'}</option>
            <option value="working">Working first</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
      </div>

      {!personal && catChips.length > 1 && (
        <div className="chip-row" style={{ marginBottom: 10 }}>
          <button className={`chip ${!cat ? 'on' : ''}`} onClick={() => setParam('cat', null)}>All categories</button>
          {catChips.map(([c, n]) => (
            <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setParam('cat', cat === c ? null : c)} aria-pressed={cat === c}>
              {c} <span className="count">{n}</span>
            </button>
          ))}
        </div>
      )}
      {!personal && countryChips.length > 1 && (
        <div className="chip-row" style={{ marginBottom: 24 }}>
          <button className={`chip ${!country ? 'on' : ''}`} onClick={() => setParam('country', null)}>All countries</button>
          {countryChips.map(([code, n]) => (
            <button key={code} className={`chip ${country === code ? 'on' : ''}`} onClick={() => setParam('country', country === code ? null : code)} aria-pressed={country === code}>
              <span aria-hidden>{flag(code)}</span> {countryName(code)} <span className="count">{n}</span>
            </button>
          ))}
        </div>
      )}

      {sorted.length > 0 ? (
        <>
          <div className="grid">
            {sorted.slice(0, limit).map((ch) => <ChannelTile key={ch.id} channel={ch} from={fromParam} />)}
          </div>
          {limit < sorted.length && (
            <div className="more-row">
              <button className="btn line" onClick={() => setLimit((l) => l + PAGE)}>
                Show more · {(sorted.length - limit).toLocaleString()} left
              </button>
            </div>
          )}
          {hiddenCount > 0 && (
            <p className="dim" style={{ textAlign: 'center', fontSize: 13, marginTop: 24 }}>
              {hiddenCount.toLocaleString()} offline or VLC-only channels are hidden. Turn on “Show offline too” to see them.
            </p>
          )}
        </>
      ) : (
        <div className="empty">
          {view === 'favorites' ? (
            <><h2>No favorites yet</h2><p>Tap the heart on any channel to keep it here.</p><Link className="btn primary" to="/browse">Browse channels</Link></>
          ) : view === 'recent' ? (
            <><h2>Nothing watched yet</h2><p>Channels you open show up here.</p><Link className="btn primary" to="/browse">Browse channels</Link></>
          ) : (
            <>
              <h2>No channels match</h2>
              <p>{hiddenCount > 0 ? 'Some matches are offline right now. Try showing offline channels, or clear the filters.' : 'Try a different word or clear the filters.'}</p>
              <div className="row" style={{ justifyContent: 'center' }}>
                {hiddenCount > 0 && <button className="btn line" onClick={() => setShowAll(true)}>Show offline too</button>}
                <button className="btn primary" onClick={() => setParams({})}>Clear filters</button>
              </div>
            </>
          )}
        </div>
      )}
    </main>
  )
}
