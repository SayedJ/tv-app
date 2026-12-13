// Movies and series from a private Xtream Codes playlist (admin only).
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Hls from 'hls.js'
import { ArrowLeft, Play, Star, Copy } from 'lucide-react'
import { api } from '../api'
import { useStore } from '../store'

const PAGE = 60
const memo = new Map() // simple in-memory cache for this visit

function useXtream(params) {
  const adminKey = useStore((s) => s.adminKey)
  const key = JSON.stringify(params)
  const [state, setState] = useState(() => (memo.has(key) ? { data: memo.get(key) } : { loading: true }))
  useEffect(() => {
    if (!adminKey || !params) return
    if (memo.has(key)) { setState({ data: memo.get(key) }); return }
    let live = true
    setState({ loading: true })
    api.xtream(adminKey, params)
      .then((d) => { memo.set(key, d); live && setState({ data: d }) })
      .catch((err) => live && setState({ error: err.message }))
    return () => { live = false }
  }, [adminKey, key])
  return state
}

function NeedsAdmin() {
  return (
    <main className="page"><div className="empty">
      <h2>Sign in as admin</h2>
      <p>Movies and series come from your private playlist, so they're only shown to the admin.</p>
      <Link className="btn primary" to="/admin">Open admin</Link>
    </div></main>
  )
}

function Poster({ src, name }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="poster">
      {src && !failed
        ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : <span className="poster-name">{name}</span>}
    </div>
  )
}

// ── List: /vod/movies or /vod/series ─────────────────────────────────
export function VodList({ kind }) { // movies | series
  const [params, setParams] = useSearchParams()
  const adminKey = useStore((s) => s.adminKey)
  const pl = params.get('pl')
  const cat = params.get('cat') || ''
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const cats = useXtream(adminKey && pl ? { pl, do: kind === 'movies' ? 'vod-cats' : 'series-cats' } : null)
  // With a search term, load everything so the search covers all categories
  const items = useXtream(adminKey && pl && (cat || q.trim().length > 1 || cats.data) ? { pl, do: kind === 'movies' ? 'vod' : 'series', ...(cat && !q.trim() ? { cat } : !q.trim() ? { cat: cats.data?.cats?.[0]?.id || '' } : {}) } : null)

  useEffect(() => { setLimit(PAGE); window.scrollTo(0, 0) }, [cat, kind])
  useEffect(() => { setLimit(PAGE) }, [q])

  // Default to the first category when none is picked (full lists can be huge)
  const activeCat = cat || (!q.trim() && cats.data?.cats?.[0]?.id) || ''

  const shown = useMemo(() => {
    let list = items.data?.items || []
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length) list = list.filter((m) => words.every((w) => m.name.toLowerCase().includes(w)))
    return list
  }, [items.data, q])

  if (!adminKey) return <NeedsAdmin />
  const title = kind === 'movies' ? 'Movies' : 'Series'

  return (
    <main className="page">
      <div className="browse-head">
        <div>
          <h1>{title}</h1>
          <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>
            {items.loading ? 'Loading…' : <><span className="num">{shown.length.toLocaleString()}</span> {kind === 'movies' ? 'movies' : 'shows'}{q.trim() ? ` matching “${q.trim()}”` : ''}</>}
          </div>
        </div>
        <div className="browse-tools" style={{ minWidth: 260 }}>
          <input type="search" placeholder={`Search all ${title.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${title}`} />
        </div>
      </div>

      {cats.error && <div className="notice bad">{cats.error}</div>}
      {cats.data && !q.trim() && (
        <div className="chip-row" style={{ marginBottom: 22 }}>
          {cats.data.cats.map((c) => (
            <button key={c.id} className={`chip ${activeCat === c.id ? 'on' : ''}`} onClick={() => setParams({ pl, cat: c.id })} aria-pressed={activeCat === c.id}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {items.error && <div className="notice bad">{items.error}</div>}
      {items.loading && (
        <div className="poster-grid" aria-hidden>
          {Array.from({ length: 12 }, (_, i) => <div key={i} className="skeleton" style={{ aspectRatio: '2/3' }} />)}
        </div>
      )}
      {items.data && (shown.length ? (
        <>
          <div className="poster-grid">
            {shown.slice(0, limit).map((m) => (
              <Link key={m.id} className="poster-tile" to={`/vod/${kind === 'movies' ? 'movie' : 'show'}/${m.id}?pl=${pl}`}>
                <Poster src={m.poster} name={m.name} />
                <div className="poster-meta">
                  <div className="tile-name" title={m.name}>{m.name}</div>
                  <div className="tile-sub">{[m.year, m.rating ? `★ ${m.rating}` : ''].filter(Boolean).join(' · ') || ' '}</div>
                </div>
              </Link>
            ))}
          </div>
          {limit < shown.length && (
            <div className="more-row"><button className="btn line" onClick={() => setLimit((l) => l + PAGE)}>Show more · {(shown.length - limit).toLocaleString()} left</button></div>
          )}
        </>
      ) : (
        <div className="empty"><h2>Nothing here</h2><p>{q.trim() ? 'Try another word.' : 'This category is empty.'}</p></div>
      ))}
    </main>
  )
}

// ── Detail: /vod/movie/:id or /vod/show/:id ─────────────────────────
export function VodDetail() {
  const { kind, id } = useParams() // movie | show
  const [params] = useSearchParams()
  const pl = params.get('pl')
  const adminKey = useStore((s) => s.adminKey)
  const navigate = useNavigate()
  const d = useXtream(adminKey && pl ? { pl, do: kind, id } : null)
  const [season, setSeason] = useState(null)

  if (!adminKey) return <NeedsAdmin />
  if (d.loading) return <main className="page"><div className="skeleton" style={{ height: 360, borderRadius: 22, marginTop: 8 }} /></main>
  if (d.error) return <main className="page"><div className="empty"><h2>Couldn't load this</h2><p>{d.error}</p><button className="btn primary" onClick={() => navigate(-1)}>Go back</button></div></main>

  const info = d.data
  const playUrl = (src, title, ext) => `/vod/play?src=${encodeURIComponent(src)}&title=${encodeURIComponent(title)}&ext=${ext || ''}`
  const seasons = info.seasons || []
  const current = seasons.find((s) => s.n === season) || seasons[0]

  return (
    <main className="page">
      <section className="vod-hero" style={info.backdrop ? { '--bd': `url("${info.backdrop}")` } : undefined}>
        <div className="vod-hero-poster"><Poster src={info.poster} name={info.name} /></div>
        <div className="vod-hero-text">
          <button className="btn ghost sm" onClick={() => navigate(-1)} style={{ marginBottom: 12 }}><ArrowLeft size={15} />Back</button>
          <h1>{info.name}</h1>
          <div className="row muted" style={{ flexWrap: 'wrap', gap: 10, fontSize: 14, marginBottom: 14 }}>
            {info.year && <span>{info.year}</span>}
            {info.duration && <span>{info.duration}</span>}
            {info.rating > 0 && <span className="row" style={{ gap: 4 }}><Star size={14} fill="var(--saffron)" color="var(--saffron)" />{info.rating}</span>}
            {info.genre && <span>{info.genre}</span>}
          </div>
          {info.plot && <p className="vod-plot">{info.plot}</p>}
          {info.cast && <p className="dim" style={{ fontSize: 13, margin: '0 0 18px' }}>With {info.cast}</p>}
          {kind === 'movie' && (
            <Link className="btn primary lg" to={playUrl(info.play, info.name, info.ext)}><Play size={18} fill="currentColor" />Play</Link>
          )}
        </div>
      </section>

      {kind === 'show' && current && (
        <section>
          {seasons.length > 1 && (
            <div className="chip-row" style={{ marginBottom: 18 }}>
              {seasons.map((s) => (
                <button key={s.n} className={`chip ${current.n === s.n ? 'on' : ''}`} onClick={() => setSeason(s.n)} aria-pressed={current.n === s.n}>Season {s.n}</button>
              ))}
            </div>
          )}
          <div className="list">
            {current.episodes.map((e) => (
              <Link key={e.id} className="list-item ep" to={playUrl(e.play, `${info.name} · S${current.n} E${e.num} ${e.title}`, e.ext)}>
                <span className="dim num" style={{ width: 28, fontSize: 13 }}>{e.num}</span>
                <div className="grow">
                  <div className="ellipsis" style={{ fontWeight: 600, fontSize: 14 }}>{e.title}</div>
                  {e.plot && <div className="dim ellipsis" style={{ fontSize: 12 }}>{e.plot}</div>}
                </div>
                {e.duration && <span className="dim" style={{ fontSize: 12 }}>{e.duration}</span>}
                <span className="ep-play"><Play size={14} fill="currentColor" /></span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {kind === 'show' && !current && <div className="empty"><h2>No episodes listed</h2></div>}
    </main>
  )
}

// ── Player: /vod/play?src=..&title=..&ext=.. ────────────────────────
export function VodPlay() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const src = params.get('src') || ''
  const title = params.get('title') || ''
  const ext = (params.get('ext') || '').toLowerCase()
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const toast = useStore((s) => s.toast)

  useEffect(() => {
    const v = videoRef.current
    if (!v || !src.startsWith('/api/relay')) return
    document.title = `${title} · IPTV Player`
    let hls
    if (ext === 'm3u8' && Hls.isSupported()) {
      hls = new Hls()
      hls.on(Hls.Events.ERROR, (_e, d) => d.fatal && setError('stream'))
      hls.loadSource(src)
      hls.attachMedia(v)
    } else {
      v.src = src
    }
    const onErr = () => setError(ext === 'mkv' || ext === 'avi' ? 'format' : 'stream')
    v.addEventListener('error', onErr)
    v.play().catch(() => {})
    return () => { v.removeEventListener('error', onErr); hls?.destroy(); v.removeAttribute('src'); v.load(); document.title = 'IPTV Player' }
  }, [src, ext, title])

  // Remember where you stopped, per file
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    const key = `tv.pos.${src.slice(-40)}`
    const onMeta = () => { try { const t = Number(localStorage.getItem(key)); if (t > 30 && t < v.duration - 60) v.currentTime = t } catch {} }
    const onTime = () => { try { if (Math.floor(v.currentTime) % 5 === 0) localStorage.setItem(key, String(Math.floor(v.currentTime))) } catch {} }
    v.addEventListener('loadedmetadata', onMeta)
    v.addEventListener('timeupdate', onTime)
    return () => { v.removeEventListener('loadedmetadata', onMeta); v.removeEventListener('timeupdate', onTime) }
  }, [src])

  const copy = async () => {
    toast('This copies a link through your site. It works in VLC while the relay is on.')
    try { await navigator.clipboard.writeText(new URL(src, location.href).href) } catch {}
  }

  return (
    <div className="player">
      <div className="stage">
        <video ref={videoRef} controls playsInline autoPlay style={{ width: '100%', height: '100%' }} />
        <div className="osd" style={{ pointerEvents: 'none' }}>
          <div className="osd-top" style={{ pointerEvents: 'auto', paddingBottom: 40 }}>
            <button className="icon-btn" onClick={() => (history.length > 1 ? navigate(-1) : navigate('/'))} aria-label="Back"><ArrowLeft size={22} /></button>
            <div className="osd-title grow"><h1 className="ellipsis">{title}</h1></div>
          </div>
        </div>
        {error && (
          <div className="stage-msg" role="alert">
            <h2>{error === 'format' ? "This browser can't play this file type" : "This didn't start"}</h2>
            <p>{error === 'format'
              ? `It's an ${ext.toUpperCase()} file. Chrome plays some of these, Safari doesn't. VLC plays all of them.`
              : 'The panel may be busy, the relay may be off or out of data, or the trial may have ended.'}</p>
            <button className="btn primary" onClick={copy}><Copy size={16} />Copy link for VLC</button>
          </div>
        )}
      </div>
    </div>
  )
}
