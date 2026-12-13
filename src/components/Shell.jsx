import React, { useEffect, useMemo, useState } from 'react'
import { NavLink, Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Home, LayoutGrid, Heart, History, Search, Menu, Shield, Settings, Crown, Lock, Film, Clapperboard } from 'lucide-react'
import { useStore, countBy, flag, visibleFor } from '../store'
import ProfileModal from './ProfileModal'

export const Mark = () => (
  <svg viewBox="0 0 64 64" aria-hidden>
    <rect width="64" height="64" rx="14" fill="#1A2C4B" />
    <rect x="10" y="16" width="44" height="30" rx="5" fill="none" stroke="#38C3B0" strokeWidth="4" />
    <path d="M28 24.5v13l11-6.5z" fill="#F3EEE3" />
    <path d="M24 52h16" stroke="#38C3B0" strokeWidth="4" strokeLinecap="round" />
  </svg>
)

function Sidebar({ open, onClose, onWho }) {
  const channels = useStore((s) => s.channels)
  const showAll = useStore((s) => s.showAll)
  const vipUnlocked = useStore((s) => s.vipUnlocked)
  const privCount = useMemo(() => channels.filter((c) => c.priv).length, [channels])
  const xtreamPl = useStore((s) => s.privPlaylists.find((p) => p.xtream))
  const profile = useStore((s) => s.profiles.find((p) => p.id === s.activeId) || s.profiles[0])
  const favCount = useStore((s) => (s.favorites[s.activeId] || []).length)
  const [params] = useSearchParams()
  const location = useLocation()
  const [moreCountries, setMoreCountries] = useState(false)

  const visible = useMemo(() => channels.filter(visibleFor(showAll)), [channels, showAll])
  const cats = useMemo(() => countBy(visible, 'cats'), [visible])
  const countries = useMemo(() => countBy(visible, 'country'), [visible])
  const names = useMemo(() => Object.fromEntries(visible.map((c) => [c.country, c.countryName])), [visible])

  const onBrowse = location.pathname === '/browse'
  const isActive = (key, value) => onBrowse && params.get(key) === value
  const shownCountries = moreCountries ? countries : countries.slice(0, 8)

  return (
    <>
      {open && <div className="side-scrim" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Channel navigation">
        <Link to="/" className="brand" onClick={onClose}><Mark />IPTV Player</Link>

        <div className="side-scroll" onClick={(e) => e.target.closest('a') && onClose()}>
          <NavLink to="/" end className="side-link"><Home size={18} />Home</NavLink>
          <NavLink to="/browse" className={() => `side-link ${onBrowse && [...params.keys()].length === 0 ? 'active' : ''}`}>
            <LayoutGrid size={18} />All channels<span className="count">{visible.length}</span>
          </NavLink>
          <NavLink to="/browse?view=favorites" className={() => `side-link ${isActive('view', 'favorites') ? 'active' : ''}`}>
            <Heart size={18} />Favorites<span className="count">{favCount || ''}</span>
          </NavLink>
          <NavLink to="/browse?view=recent" className={() => `side-link ${isActive('view', 'recent') ? 'active' : ''}`}>
            <History size={18} />Recently watched
          </NavLink>
          {vipUnlocked && (
            <NavLink to="/browse?view=vip" className={() => `side-link ${isActive('view', 'vip') ? 'active' : ''}`}>
              <Crown size={18} style={{ color: 'var(--saffron)' }} />VIP channels
            </NavLink>
          )}

          {privCount > 0 && (
            <NavLink to="/browse?view=private" className={() => `side-link ${isActive('view', 'private') ? 'active' : ''}`}>
              <Lock size={18} />Private playlist<span className="count">{privCount}</span>
            </NavLink>
          )}
          {xtreamPl && (
            <>
              <NavLink to={`/vod/movies?pl=${xtreamPl.id}`} className="side-link"><Film size={18} />Movies</NavLink>
              <NavLink to={`/vod/series?pl=${xtreamPl.id}`} className="side-link"><Clapperboard size={18} />Series</NavLink>
            </>
          )}

          {cats.length > 0 && <div className="side-head">Categories</div>}
          {cats.map(([cat, n]) => (
            <Link key={cat} to={`/browse?cat=${encodeURIComponent(cat)}`} className={`side-link ${isActive('cat', cat) ? 'active' : ''}`}>
              {cat}<span className="count">{n}</span>
            </Link>
          ))}

          {countries.length > 0 && <div className="side-head">Countries</div>}
          {shownCountries.map(([code, n]) => (
            <Link key={code} to={`/browse?country=${code}`} className={`side-link ${isActive('country', code) ? 'active' : ''}`}>
              <span className="flag" aria-hidden>{flag(code)}</span>{names[code] || code}<span className="count">{n}</span>
            </Link>
          ))}
          {countries.length > 8 && (
            <button className="side-more" onClick={() => setMoreCountries((v) => !v)}>
              {moreCountries ? 'Show fewer countries' : `Show all ${countries.length} countries`}
            </button>
          )}
        </div>

        <div className="side-foot">
          <NavLink to="/settings" className="side-link" onClick={onClose}><Settings size={18} />Settings</NavLink>
          <NavLink to="/admin" className="side-link" onClick={onClose}><Shield size={18} />Admin</NavLink>
          <button className="who" onClick={onWho}>
            <span className="avatar" style={{ background: profile.color }}>{profile.name[0]?.toUpperCase()}</span>
            <span className="grow">
              <span style={{ display: 'block', fontWeight: 600, fontSize: 14 }} className="ellipsis">{profile.name}</span>
              <span className="dim" style={{ fontSize: 12 }}>Switch profile</span>
            </span>
          </button>
        </div>
      </aside>
    </>
  )
}

function Topbar({ onMenu }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const location = useLocation()
  const [q, setQ] = useState(params.get('q') || '')
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Keep the box in sync when navigating
  useEffect(() => { setQ(params.get('q') || '') }, [location.search])

  // Type to search: results update as you type
  const onChange = (value) => {
    setQ(value)
    const next = new URLSearchParams(location.pathname === '/browse' ? params : undefined)
    value.trim() ? next.set('q', value) : next.delete('q')
    navigate(`/browse?${next}`, { replace: location.pathname === '/browse' })
  }

  // "/" focuses search
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName)) {
        e.preventDefault()
        document.getElementById('global-search')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header className={`topbar ${scrolled ? 'scrolled' : ''}`}>
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label="Open menu"><Menu size={20} /></button>
      <div className="search" role="search">
        <Search size={17} />
        <input
          id="global-search"
          type="search"
          placeholder="Search channels, countries, leagues…"
          value={q}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Search channels"
          autoComplete="off"
        />
      </div>
    </header>
  )
}

export default function Shell({ children }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [whoOpen, setWhoOpen] = useState(false)
  return (
    <div className="shell">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} onWho={() => { setMenuOpen(false); setWhoOpen(true) }} />
      <div className="main">
        <Topbar onMenu={() => setMenuOpen(true)} />
        {children}
      </div>
      {whoOpen && <ProfileModal onClose={() => setWhoOpen(false)} />}
    </div>
  )
}
