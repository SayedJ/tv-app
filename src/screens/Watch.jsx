import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom'
import Hls from 'hls.js'
import {
  ArrowLeft, ChevronUp, ChevronDown, Heart, Maximize, Minimize, PictureInPicture2,
  ListVideo, Volume2, VolumeX, Copy, RotateCw, X
} from 'lucide-react'
import { useStore, visibleFor, pad, STATUS_TEXT } from '../store'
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
          : channels.filter(visibleFor(showAll))
  const cat = p.get('cat')
  const country = p.get('country')
  if (cat) list = list.filter((c) => c.cats.includes(cat))
  if (country) list = list.filter((c) => c.country === country)
  return list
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
  const favIds = useStore((s) => s.favorites[s.activeId] || [])
  const recentIds = useStore((s) => (s.history[s.activeId] || []).map((h) => h.id))
  const toggleFav = useStore((s) => s.toggleFav)
  const pushHistory = useStore((s) => s.pushHistory)
  const toast = useStore((s) => s.toast)
  const vipCount = useStore((s) => s.vipCount)
  const vipUnlocked = useStore((s) => s.vipUnlocked)

  const channel = byId[id]
  const isFav = favIds.includes(id)

  const videoRef = useRef(null)
  const hlsRef = useRef(null)
  const timerRef = useRef(null)
  const playerRef = useRef(null)
  const listRef = useRef(null)

  const [sourceIdx, setSourceIdx] = useState(0)
  const [tried, setTried] = useState([])
  const [phase, setPhase] = useState('loading') // loading | playing | failed | blocked
  const [muted, setMuted] = useState(false)
  const [needsTap, setNeedsTap] = useState(false)
  const [osd, setOsd] = useState(true)
  const [listOpen, setListOpen] = useState(() => window.innerWidth > 1100)
  const [fullscreen, setFullscreen] = useState(false)

  // ‑‑ the zap list (memo on stable inputs; favIds/recentIds identity changes are fine)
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

  // Sources: browser-blocked (http on https page) go last
  const sources = useMemo(() => {
    if (!channel) return []
    return channel.urls.map((url, i) => ({ url, i, blocked: isBlockedHere(url) }))
  }, [channel])

  // Reset when the channel changes; start from the checker's best URL
  useEffect(() => {
    if (!channel) return
    const order = [...sources].sort((a, b) => Number(a.blocked) - Number(b.blocked) || (a.i === channel.st[1] ? -1 : b.i === channel.st[1] ? 1 : a.i - b.i))
    const first = order[0]
    setTried([])
    setNeedsTap(false)
    if (!first || first.blocked) {
      setPhase('blocked')
      setSourceIdx(first ? first.i : 0)
    } else {
      setPhase('loading')
      setSourceIdx(first.i)
    }
    pushHistory(channel.id)
    document.title = `${channel.name} · IPTV Player`
    return () => { document.title = 'IPTV Player' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id])

  const nextSource = useCallback((failedIdx) => {
    const done = [...new Set([...tried, failedIdx])]
    setTried(done)
    const next = sources.find((s) => !s.blocked && !done.includes(s.i))
    if (next) {
      setSourceIdx(next.i)
      setPhase('loading')
    } else {
      setPhase(sources.every((s) => s.blocked) ? 'blocked' : 'failed')
    }
  }, [tried, sources])

  // ‑‑ playback for the current source
  useEffect(() => {
    const video = videoRef.current
    if (!channel || !video || phase === 'blocked' || phase === 'failed') return
    const src = sources.find((s) => s.i === sourceIdx)
    if (!src || src.blocked) return

    let cancelled = false
    const fail = () => { if (!cancelled) { cancelled = true; teardown(); nextSource(src.i) } }

    const teardown = () => {
      clearTimeout(timerRef.current)
      if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null }
    }

    const start = async () => {
      try {
        await video.play()
      } catch (err) {
        if (err.name === 'NotAllowedError') {
          video.muted = true
          setMuted(true)
          setNeedsTap(true)
          try { await video.play() } catch { /* still waiting on a tap */ }
        }
      }
    }

    const onPlaying = () => { clearTimeout(timerRef.current); if (!cancelled) setPhase('playing') }
    const onError = () => fail()
    video.addEventListener('playing', onPlaying)
    video.addEventListener('error', onError)

    timerRef.current = setTimeout(fail, START_TIMEOUT_MS)

    const direct = /\.(mp4|webm|mov)(\?|$)/i.test(src.url)
    if (!direct && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true, lowLatencyMode: true, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3 })
      hlsRef.current = hls
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return }
        fail()
      })
      hls.on(Hls.Events.MANIFEST_PARSED, start)
      hls.loadSource(src.url)
      hls.attachMedia(video)
    } else {
      video.src = src.url // Safari plays HLS natively
      video.load()
      start()
    }

    return () => {
      cancelled = true
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('error', onError)
      teardown()
      video.removeAttribute('src')
      video.load()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel?.id, sourceIdx, phase === 'loading' || phase === 'playing'])

  // ‑‑ OSD auto-hide
  const poke = useCallback(() => {
    setOsd(true)
    clearTimeout(poke.t)
    poke.t = setTimeout(() => setOsd(false), 3200)
  }, [])
  useEffect(() => { poke() }, [id, poke])

  // ‑‑ fullscreen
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
    const url = channel.urls[sourceIdx] || channel.urls[0]
    try { await navigator.clipboard.writeText(url); toast('Stream link copied — paste it in VLC') } catch { prompt('Copy this link into VLC:', url) }
  }

  // ‑‑ keyboard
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

  // keep current channel visible in the list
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

        {phase === 'loading' && <div className="stage-msg" aria-live="polite"><div className="spinner" style={{ margin: '0 auto' }} /></div>}

        {phase === 'failed' && (
          <div className="stage-msg" role="alert">
            <h2>This channel isn't responding</h2>
            <p>We tried {channel.urls.length > 1 ? `all ${channel.urls.length} sources` : 'its stream'}. It may be offline or blocked in your country. You can try again, or open the link in VLC.</p>
            <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn line" onClick={copyLink}><Copy size={16} />Copy link for VLC</button>
              <button className="btn primary" onClick={() => { setTried([]); setSourceIdx(sources.find((s) => !s.blocked)?.i ?? 0); setPhase('loading') }}><RotateCw size={16} />Try again</button>
            </div>
          </div>
        )}

        {phase === 'blocked' && (
          <div className="stage-msg" role="alert">
            <h2>Browsers can't play this one</h2>
            <p>This channel only has an unsecured (http) stream, and browsers block those on secure sites. It should play in VLC or another IPTV app.</p>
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
                {[STATUS_TEXT[channel.st[0]], channel.cats[0], channel.countryName, channel.quality].filter(Boolean).join(' · ')}
                {channel.vip && <span className="vip-tag">VIP</span>}
              </div>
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

            {sources.length > 1 && (
              <div className="sources" role="group" aria-label="Stream source">
                {sources.map((s) => (
                  <button
                    key={s.i}
                    className={`source ${s.i === sourceIdx ? 'on' : ''}`}
                    disabled={s.blocked}
                    title={s.blocked ? 'Unsecured stream — blocked by the browser' : s.url}
                    onClick={() => { setTried([]); setSourceIdx(s.i); setPhase('loading') }}
                  >
                    Source {s.i + 1}{s.blocked && ' · http'}{tried.includes(s.i) && ' · failed'}
                  </button>
                ))}
              </div>
            )}
            <div style={{ marginLeft: sources.length > 1 ? 0 : 'auto', display: 'flex', gap: 4 }}>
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
      </aside>
    </div>
  )
}
