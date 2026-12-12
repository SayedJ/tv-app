import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Play } from 'lucide-react'
import { useStore, countBy, visibleFor, pad, timeAgo } from '../store'
import { Rail, Logo, StatusDot, TileSkeletons } from '../components/ChannelTile'

const RAIL_SIZE = 16
// Working channels first, then unchecked, keeping channel order
const rank = (ch) => (ch.st[0] === 1 ? 0 : ch.st[0] === 0 ? 1 : 2)
const best = (list) => [...list].sort((a, b) => rank(a) - rank(b) || a.num - b.num)

export default function Home() {
  const status = useStore((s) => s.status)
  const error = useStore((s) => s.error)
  const channels = useStore((s) => s.channels)
  const byId = useStore((s) => s.byId)
  const showAll = useStore((s) => s.showAll)
  const checkedAt = useStore((s) => s.checkedAt)
  const profile = useStore((s) => s.profiles.find((p) => p.id === s.activeId) || s.profiles[0])
  const recentIds = useStore((s) => (s.history[s.activeId] || []).map((h) => h.id))
  const favIds = useStore((s) => s.favorites[s.activeId] || [])
  const load = useStore((s) => s.load)

  const visible = useMemo(() => channels.filter(visibleFor(showAll)), [channels, showAll])

  const recent = recentIds.map((id) => byId[id]).filter(Boolean)
  const favorites = favIds.map((id) => byId[id]).filter(Boolean)

  const hero = useMemo(() => {
    const lastWorking = recent.find((c) => c.st[0] === 1)
    if (lastWorking) return { ch: lastWorking, label: 'Pick up where you left off' }
    const sport = best(visible.filter((c) => c.cats.includes('Sports')))[0]
    if (sport) return { ch: sport, label: 'Sports on now' }
    return visible[0] ? { ch: best(visible)[0], label: 'On air' } : null
  }, [visible, recent])

  const catRails = useMemo(() => {
    const counts = countBy(visible, 'cats')
    const order = ['Sports', 'News']
    counts.sort((a, b) => {
      const ia = order.indexOf(a[0]); const ib = order.indexOf(b[0])
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || b[1] - a[1]
    })
    return counts.filter(([c]) => c !== 'General').slice(0, 5)
  }, [visible])

  const countryRails = useMemo(() => countBy(visible, 'country').slice(0, 3), [visible])

  if (status === 'loading' || status === 'idle') {
    return <main className="page"><div className="skeleton" style={{ height: 220, borderRadius: 22, margin: '8px 0 40px' }} /><TileSkeletons /></main>
  }

  if (status === 'error') {
    return (
      <main className="page">
        <div className="empty">
          <h2>Channels didn't load</h2>
          <p>{error}</p>
          <button className="btn primary" onClick={() => load(true)}>Try again</button>
        </div>
      </main>
    )
  }

  if (!channels.length) {
    return (
      <main className="page">
        <div className="empty">
          <h2>No channels yet</h2>
          <p>The admin adds playlists once, and every profile sees the channels. If you're the admin, sign in to add the first playlist.</p>
          <Link className="btn primary" to="/admin">Open admin</Link>
        </div>
      </main>
    )
  }

  const { ch } = hero || {}

  return (
    <main className="page">
      {ch && (
        <section className="hero" aria-label="Featured channel">
          <div className="hero-num num" aria-hidden>{pad(ch.num)}</div>
          <div>
            <div className="hero-label"><StatusDot code={ch.st[0]} />{hero.label}</div>
            <h1>{ch.name}</h1>
            <p className="muted" style={{ margin: '0 0 20px' }}>
              {[ch.cats.join(', '), ch.countryName, ch.league].filter(Boolean).join(' · ')}
            </p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <Link className="btn primary lg" to={`/watch/${ch.id}`}><Play size={18} fill="currentColor" />Watch now</Link>
              <span className="dim" style={{ fontSize: 13 }}>
                Hi {profile.name} · {visible.length.toLocaleString()} channels · checked {timeAgo(checkedAt)}
              </span>
            </div>
          </div>
          <div className="hero-logo"><Logo channel={ch} /></div>
        </section>
      )}

      <Rail title="Continue watching" channels={recent.slice(0, RAIL_SIZE)} to="/browse?view=recent" from="view=recent" />
      <Rail title="Your favorites" count={favorites.length} channels={favorites.slice(0, RAIL_SIZE)} to="/browse?view=favorites" from="view=favorites" />

      {catRails.map(([cat, n]) => (
        <Rail
          key={cat}
          title={cat}
          count={n}
          to={`/browse?cat=${encodeURIComponent(cat)}`}
          from={`cat=${cat}`}
          channels={best(visible.filter((c) => c.cats.includes(cat))).slice(0, RAIL_SIZE)}
        />
      ))}

      {countryRails.map(([code, n]) => {
        const list = best(visible.filter((c) => c.country === code))
        return (
          <Rail
            key={code}
            title={list[0]?.countryName || code}
            count={n}
            to={`/browse?country=${code}`}
            from={`country=${code}`}
            channels={list.slice(0, RAIL_SIZE)}
          />
        )
      })}
    </main>
  )
}
