import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom'
import Hls from 'hls.js'
import {
  ArrowLeft, ChevronUp, ChevronDown, Heart, Maximize, Minimize, PictureInPicture2,
  ListVideo, Volume2, VolumeX, Copy, RotateCw, X
} from 'lucide-react'
import { useStore, visibleFor, pad, statusText } from '../store'
import { api } from '../api'
import { Logo, StatusDot } from '../components/ChannelTile'

const START_TIMEOUT_MS = 15000
const pageIsSecure = typeof location !== 'undefined' && location.protocol === 'https:'
const isBlockedHere = (url) => pageIsSecure && url.startsWith('http:')

// Same filters as the browse page, so up/down zaps through what you were looking at
function zapListFor(from, channels, byId, favIds, recentIds, showAll) {
  const p = new URLSearchParams(from || '')
  const view = p.get('view')
  let list =
    view === 'favorites' ? favIds.map((id) => byId[id]).filter(Boolean)
      : view === 'recent' ? recentIds.map((id) => byId[id]).filter(Boolean)
        : view === 'vip' ? channels.filter((c) => c.vip)
          : view === 'private' ? channels.filter((c) => c.priv)
            : channels.filter(visibleFor(showAll))
  const cat = p.get('cat')
  const country = p.get('country')
  if (cat) list = list.filter((c) => c.cats.includes(cat))
  if (country) list = list.filter((c) => c.country === country)
  return list
}

// The order we try things in:
//  1. direct streams the browser is allowed to load (best one from the checker first)
//  2. the same streams through our relay (for HTTP-only or CORS-blocked streams)
// Channels the checker marked "needs relay" skip step 1.
function buildAttempts(channel, relayOn, vipCode) {
  // Private channels: only through our relay with the signed links the server gave us
  if (channel.priv) return (channel.relay || []).map((src, i) => ({ url: channel.urls[i], i, relay: true, src }))
  const best = channel.st[1] || 0
  const order = channel.urls.map((url, i) => ({ url, i })).sort((a, b) => (a.i === best ? -1 : b.i === best ? 1 : a.i - b.i))
  const direct = channel.st[0] === 2 ? [] : order.filter((s) => !isBlockedHere(s.url)).map((s) => ({ ...s, relay: false, src: s.url }))
  const relayed = relayOn
    ? order.map((s) => ({
        ...s,
        relay: true,
        src: `/api/relay?id=${encodeURIComponent(channel.id)}&i=${s.i}${channel.vip && vipCode ? `&v=${encodeURIComponent(vipCode)}` : ''}`
      }))
    : []
  return [...direct, ...relayed]
}

// TV guide for private Xtream channels: now + coming up
const hhmm = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
function useGuide(channel) {
  const adminKey = useStore((s) => s.adminKey)
  const [items, setItems] = useState([])
  const [, tick] = useState(0)
  useEffect(() => {
    setItems([])
    if (!channel?.priv || !channel.sid || !adminKey) return
    let live = true
    const load = () => api.xtream(adminKey, { do: 'epg', ch: channel.id }).then((d) => live && setItems(d.items)).catch(() => {})
    load()
    const t = setInterval(() => { tick((n) => n + 1); load() }, 5 * 60 * 1000)
    return () => { live = false; clearInterval(t) }
  }, [channel?.id, adminKey])
  const now = Date.now() / 1000
  const current = items.find((e) => e.start <= now && e.end > now)
  const upcoming = items.filter((e) => e.start > now)
  return { current, upcoming }
}

export default function Watch() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const from = params.get('from') || ''
  const navigate = useNavigate()

  const status = useStore((s) => s.status)
  const channels = useStore((s) => s.channels)
  const byId = useStore((s) => s.byId)
  const showAll = useStore((s) => s.showAll)
  const relayOn = useStore((s) => s.relayOn)
  const vipCode = useStore((s) => s.vipCode)
  const favIds = useStore((s) => s.favorites[s.activeId] || [])
  const recentIds = useStore((s) => (s.history[s.activeId] || []).map((h) => h.id))
  const toggleFav = useStore((s) => s.toggleFav)
  const pushHistory = useStore((s) => s.pushHistory)
  const toast = useStore((s) => s.toast)
  const vipCount = useStore((s) => s.vipCount)
  const vipUnlocked = useStore((s) => s.vipUnlocked)

  const channel = byId[id]
  const isFav = favIds.includes(id)
  const guide = useGuide(channel)

  const videoRef = useRef(null)
  const hlsRef = useRef(null)
  const timerRef = useRef(null)
  const playerRef = useRef(null)
  const listRef = useRef(null)

  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState([]) // attempt indexes that failed
  const [phase, setPhase] = useState('loading') // loading | playing | failed | blocked | limit
  const [run, setRun] = useState(0) // bump to retry the same attempt
  const [muted, setMuted] = useState(false)
  const [needsTap, setNeedsTap] = useState(false)
  const [osd, setOsd] = useState(true)
  const [listOpen, setListOpen] = useState(() => window.innerWidth > 1100)
  const [fullscreen, setFullscreen] = useState(false)

  const zap = useMemo(
    () => zapListFor(from, channels, byId, favIds, recentIds, showAll),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [from, channels, byId, showAll, favIds.join(), recentIds.slice(0, 1).join()]
  )
  const pos = zap.findIndex((c) => c.id === id)

  const go = useCallback((delta) => {
    if (!zap.length) return
    const i = pos === -1 ? 0 : (pos + delta + zap.length) % zap.length
    navigate(`/watch/${zap[i].id}${from ? `?from=${encodeURIComponent(from)}` : ''}`, { replace: true })
  }, [zap, pos, from, navigate])

  const attempts = useMemo(() => (channel ? buildAttempts(channel, relayOn, vipCode) : []), [channel, relayOn, vipCode])
  const current = attempts[attempt]

  // New channel: start from the first attempt
  useEffect(() => {
    if (!channel) return
    setAttempt(0)
    setFailed([])
    setNeedsTap(false)
    setPhase(attempts.length ? 'loading' : 'blocked')
    pushHistory(channel.id)
    document.title = `${channel.name} · IPTV Player`
    return () => { document.title = 'IPTV Player' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id])

  const moveOn = useCallback((failedIdx, reason) => {
    if (reason === 'limit') {
      // Relay is out of data: skip all relay attempts
      setPhase('limit')
      return
    }
    setFailed((f) => [...new Set([...f, failedIdx])])
    const next = failedIdx + 1
    if (next < attempts.length) {
      setAttempt(next)
      setPhase('loading')
    } else {
      setPhase('failed')
    }
  }, [attempts.length])

  // Play the current attempt
  useEffect(() => {
    const video = videoRef.current
    // 'playing' too: on a channel switch this runs before the reset sets 'loading'
    if (!channel || !video || !current || !(phase === 'loading' || phase === 'playing')) return

    let done = false
    const teardown = () => {
      clearTimeout(timerRef.current)
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null }
    }
    const fail = (reason) => { if (!done) { done = true; teardown(); moveOn(attempt, reason) } }

    const start = async () => {
      try {
        await video.play()
      } catch (err) {
        if (err.name === 'NotAllowedError') {
          video.muted = true
          setMuted(true)
          setNeedsTap(true)
          try { await video.play() } catch { /* waiting on a tap */ }
        }
      }
    }

    const onPlaying = () => { clearTimeout(timerRef.current); if (!done) { done = true; setPhase('playing') } }
    const onError = () => fail()
    video.addEventListener('playing', onPlaying)
    video.addEventListener('error', onError)
    timerRef.current = setTimeout(() => fail(), START_TIMEOUT_MS)

    const directFile = !current.relay && /\.(mp4|webm|mov)(\?|$)/i.test(current.src)
    if (!directFile && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true, lowLatencyMode: true, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3 })
      hlsRef.current = hls
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return
        if (data.response?.code === 429) return fail('limit')
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return }
        fail()
      })
      hls.on(Hls.Events.MANIFEST_PARSED, start)
      hls.loadSource(current.src)
      hls.attachMedia(video)
    } else {
      video.src = current.src // Safari plays HLS natively
      video.load()
      start()
    }

    return () => {
      done = true
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('error', onError)
      teardown()
      video.removeAttribute('src')
      video.load()
    }
    // Stays mounted while loading -> playing; only re-runs for a new channel,
    // a new attempt, a retry, or after a failure. (Depending on `phase` itself
    // would tear the player down the moment it starts playing.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id, attempt, run, phase === 'loading' || phase === 'playing'])

  const retry = () => { setFailed([]); setAttempt(0); setPhase('loading'); setRun((r) => r + 1) }
  const pickSource = (urlIndex) => {
    // Prefer the direct version of that source, fall back to its relayed one
    const idx = attempts.findIndex((a) => a.i === urlIndex && !a.relay)
    const relayIdx = attempts.findIndex((a) => a.i === urlIndex && a.relay)
    const target = idx !== -1 ? idx : relayIdx
    if (target === -1) return
    setAttempt(target); setPhase('loading'); setRun((r) => r + 1)
  }

  // OSD auto-hide
  const poke = useCallback(() => {
    setOsd(true)
    clearTimeout(poke.t)
    poke.t = setTimeout(() => setOsd(false), 3200)
  }, [])
  useEffect(() => { poke() }, [id, poke])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen()
    else playerRef.current?.requestFullscreen?.().catch(() => videoRef.current?.webkitEnterFullscreen?.())
  }, [])
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  const toggleMute = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
    setNeedsTap(false)
  }, [])

  const togglePip = async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await videoRef.current?.requestPictureInPicture()
    } catch { toast('Picture-in-picture is not available for this stream') }
  }

  const copyLink = async () => {
    const url = channel.urls[current?.i ?? 0] || channel.urls[0]
    try { await navigator.clipboard.writeText(url); toast('Stream link copied — paste it in VLC') } catch { prompt('Copy this link into VLC:', url) }
  }

  useEffect(() => {
    const onKey = (e) => {
      if (/input|textarea|select/i.test(document.activeElement?.tagName)) return
      poke()
      if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); go(1) }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); go(-1) }
      else if (e.key === 'f') toggleFullscreen()
      else if (e.key === 'm') toggleMute()
      else if (e.key === 'l') setListOpen((v) => !v)
      else if (e.key === 'Escape' && !document.fullscreenElement) navigate(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, poke, toggleFullscreen, toggleMute, navigate])

  useEffect(() => {
    listRef.current?.querySelector('.zap-item.on')?.scrollIntoView({ block: 'nearest' })
  }, [id, listOpen])

  if (status !== 'ready') {
    return <div className="player"><div className="stage"><div className="spinner" /></div></div>
  }

  if (!channel) {
    return (
      <div className="player">
        <div className="stage">
          <div className="stage-msg">
            <h2>Channel not available</h2>
            <p>{vipCount > 0 && !vipUnlocked
              ? 'It may be a VIP channel. Enter the VIP code in Settings to unlock VIP channels.'
              : 'It may have been removed from the playlist.'}</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link className="btn line" to="/settings">Settings</Link>
              <Link className="btn primary" to="/">Back to home</Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const closeTo = () => (window.history.length > 1 ? navigate(-1) : navigate('/'))

  return (
    <div className="player" ref={playerRef}>
      <div className="stage" onMouseMove={poke} onClick={poke} style={{ cursor: osd ? 'default' : 'none' }}>
        <video ref={videoRef} playsInline autoPlay muted={muted} />

        {phase === 'loading' && (
          <div className="stage-msg" aria-live="polite">
            <div className="spinner" style={{ margin: '0 auto' }} />
            {current?.relay && <p className="muted" style={{ marginTop: 14, fontSize: 13 }}>Connecting through the relay…</p>}
          </div>
        )}

        {phase === 'failed' && (
          <div className="stage-msg" role="alert">
            <h2>This channel isn't responding</h2>
            <p>We tried {channel.urls.length > 1 ? `all ${channel.urls.length} sources` : 'its stream'}{relayOn ? ', directly and through the relay' : ''}. It may be offline or blocked in your country.</p>
            <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn line" onClick={copyLink}><Copy size={16} />Copy link for VLC</button>
              <button className="btn primary" onClick={retry}><RotateCw size={16} />Try again</button>
            </div>
          </div>
        )}

        {phase === 'blocked' && (
          <div className="stage-msg" role="alert">
            <h2>Browsers can't play this one</h2>
            <p>This channel only has an unsecured (http) stream, and the relay is turned off. It should play in VLC or another IPTV app.</p>
            <button className="btn primary" onClick={copyLink}><Copy size={16} />Copy link for VLC</button>
          </div>
        )}

        {phase === 'limit' && (
          <div className="stage-msg" role="alert">
            <h2>Relay is resting until next month</h2>
            <p>This channel needs the relay, and it has used its free data for this month. It still plays in VLC.</p>
            <button className="btn primary" onClick={copyLink}><Copy size={16} />Copy link for VLC</button>
          </div>
        )}

        {needsTap && phase === 'playing' && (
          <button className="btn primary" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)' }} onClick={toggleMute}>
            <Volume2 size={18} />Tap for sound
          </button>
        )}

        <div className={`osd ${osd || phase !== 'playing' ? '' : 'hidden'}`}>
          <div className="osd-top">
            <button className="icon-btn" onClick={closeTo} aria-label="Back"><ArrowLeft size={22} /></button>
            <div className="osd-num" aria-hidden>{pad(channel.num)}</div>
            <div className="osd-title grow">
              <h1 className="ellipsis">{channel.name}</h1>
              <div className="row muted" style={{ fontSize: 13, gap: 8 }}>
                <StatusDot code={channel.st[0]} />
                {[channel.priv ? 'Private' : statusText(channel.st[0]), channel.cats[0], channel.countryName, channel.quality].filter(Boolean).join(' · ')}
                {channel.vip && <span className="vip-tag">VIP</span>}
                {phase === 'playing' && current?.relay && !channel.priv && <span className="q-tag">Relay</span>}
              </div>
              {guide.current && (
                <div className="epg">
                  <span className="epg-now">Now: {guide.current.title}</span> · {hhmm(guide.current.start)}–{hhmm(guide.current.end)}
                  <div className="epg-bar"><i style={{ width: `${Math.min(100, ((Date.now() / 1000 - guide.current.start) / (guide.current.end - guide.current.start)) * 100)}%` }} /></div>
                  {guide.upcoming[0] && <>Next: {guide.upcoming[0].title} · {hhmm(guide.upcoming[0].start)}</>}
                </div>
              )}
            </div>
            <button className="icon-btn" onClick={() => setListOpen((v) => !v)} aria-label={listOpen ? 'Hide channel list' : 'Show channel list'} aria-pressed={listOpen}>
              <ListVideo size={20} />
            </button>
          </div>

          <div className="osd-bottom">
            <button className="icon-btn" onClick={() => go(-1)} aria-label="Previous channel" title="Previous channel (↑)"><ChevronUp size={22} /></button>
            <button className="icon-btn" onClick={() => go(1)} aria-label="Next channel" title="Next channel (↓)"><ChevronDown size={22} /></button>
            <button className="icon-btn" onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} title="Mute (m)">{muted ? <VolumeX size={20} /> : <Volume2 size={20} />}</button>
            <button className="icon-btn" onClick={() => toast(toggleFav(channel.id) ? 'Added to favorites' : 'Removed from favorites')} aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={isFav}>
              <Heart size={20} fill={isFav ? 'var(--signal)' : 'none'} color={isFav ? 'var(--signal)' : 'currentColor'} />
            </button>

            {channel.urls.length > 1 && (
              <div className="sources" role="group" aria-label="Stream source">
                {channel.urls.map((url, i) => {
                  const usable = attempts.some((a) => a.i === i)
                  const allFailed = attempts.every((a, k) => a.i !== i || failed.includes(k))
                  return (
                    <button
                      key={i}
                      className={`source ${current?.i === i ? 'on' : ''}`}
                      disabled={!usable}
                      title={usable ? url : 'Unsecured stream and the relay is off'}
                      onClick={() => pickSource(i)}
                    >
                      Source {i + 1}{usable && allFailed && failed.length > 0 && ' · failed'}
                    </button>
                  )
                })}
              </div>
            )}
            <div style={{ marginLeft: channel.urls.length > 1 ? 0 : 'auto', display: 'flex', gap: 4 }}>
              {document.pictureInPictureEnabled && <button className="icon-btn" onClick={togglePip} aria-label="Picture in picture"><PictureInPicture2 size={20} /></button>}
              <button className="icon-btn" onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title="Full screen (f)">
                {fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      <aside className={`zap ${listOpen ? '' : 'closed'}`} aria-label="Channel list" aria-hidden={!listOpen}>
        <div className="zap-head">
          <h2>{zap.length.toLocaleString()} channels</h2>
          <button className="icon-btn" onClick={() => setListOpen(false)} aria-label="Hide channel list"><X size={18} /></button>
        </div>
        <div className="zap-list" ref={listRef}>
          {zap.slice(Math.max(0, pos - 150), Math.max(0, pos - 150) + 300).map((c) => (
            <button
              key={c.id}
              className={`zap-item ${c.id === id ? 'on' : ''}`}
              onClick={() => navigate(`/watch/${c.id}${from ? `?from=${encodeURIComponent(from)}` : ''}`, { replace: true })}
              tabIndex={listOpen ? 0 : -1}
            >
              <span className="n">{pad(c.num)}</span>
              <span className="list-logo"><Logo channel={c} className="dim" /></span>
              <span className="grow ellipsis" style={{ fontSize: 14, fontWeight: c.id === id ? 700 : 500 }}>{c.name}</span>
              <StatusDot code={c.st[0]} />
            </button>
          ))}
        </div>
        {(guide.current || guide.upcoming.length > 0) && (
          <div className="zap-epg">
            <h3>On {channel.name}</h3>
            {[guide.current, ...guide.upcoming].filter(Boolean).slice(0, 5).map((e) => (
              <div key={e.start}><time>{hhmm(e.start)}</time><span className={e === guide.current ? 'epg-now' : ''}>{e.title}</span></div>
            ))}
          </div>
        )}
      </aside>
    </div>
  )
}
