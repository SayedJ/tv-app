import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Heart, Play } from 'lucide-react'
import { useStore, pad, STATUS_TEXT } from '../store'

export function Logo({ channel, className = 'tile-initials' }) {
  const [failed, setFailed] = useState(false)
  if (channel.logo && !failed) {
    return <img src={channel.logo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  }
  const initials = channel.name.replace(/\(.*?\)|\[.*?\]/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return <span className={className}>{initials || '·'}</span>
}

export const StatusDot = ({ code }) => <span className={`dot s${code}`} title={STATUS_TEXT[code]} aria-label={STATUS_TEXT[code]} />

export default function ChannelTile({ channel, from }) {
  const isFav = useStore((s) => (s.favorites[s.activeId] || []).includes(channel.id))
  const relayOn = useStore((s) => s.relayOn)
  const toggleFav = useStore((s) => s.toggleFav)
  const toast = useStore((s) => s.toast)
  const code = channel.st[0]

  const sub = [channel.cats[0], channel.countryName].filter(Boolean).join(' · ')
  const stateLabel = code === 3 ? 'Offline' : code === 2 && !relayOn ? 'Plays in VLC only' : ''

  return (
    <div className={`tile ${code === 3 ? 'is-down' : ''}`}>
      <Link to={`/watch/${channel.id}${from ? `?from=${encodeURIComponent(from)}` : ''}`} aria-label={`Watch ${channel.name}`}>
        <div className="tile-plate">
          <Logo channel={channel} />
          <span className="tile-no">{pad(channel.num)}</span>
          <span className="tile-flags">
            {channel.vip && <span className="vip-tag">VIP</span>}
            {channel.priv && <span className="q-tag">Private</span>}
            {!channel.priv && code === 2 && relayOn && <span className="q-tag" title="Plays through our relay">Relay</span>}
            {channel.quality && <span className="q-tag">{channel.quality}</span>}
          </span>
          {stateLabel && <span className="tile-state">{stateLabel}</span>}
          {!stateLabel && <span className="tile-play"><Play size={15} fill="currentColor" /></span>}
        </div>
      </Link>
      <div className="tile-meta">
        <StatusDot code={code} />
        <div className="tile-text">
          <div className="tile-name" title={channel.name}>{channel.name}</div>
          <div className="tile-sub">{sub || 'General'}</div>
        </div>
        <button
          className={`fav-btn ${isFav ? 'on' : ''}`}
          aria-pressed={isFav}
          aria-label={isFav ? `Remove ${channel.name} from favorites` : `Add ${channel.name} to favorites`}
          onClick={() => toast(toggleFav(channel.id) ? 'Added to favorites' : 'Removed from favorites')}
        >
          <Heart size={16} fill={isFav ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  )
}

export function Rail({ title, count, to, channels, from }) {
  if (!channels.length) return null
  return (
    <section className="rail">
      <div className="rail-head">
        <h2>{title}{count != null && <span className="count num">{count}</span>}</h2>
        {to && <Link to={to}>See all</Link>}
      </div>
      <div className="rail-track">
        {channels.map((ch) => <ChannelTile key={ch.id} channel={ch} from={from} />)}
      </div>
    </section>
  )
}

export function TileSkeletons({ n = 12 }) {
  return (
    <div className="grid" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <div key={i}>
          <div className="skeleton" style={{ aspectRatio: '16/10' }} />
          <div className="skeleton" style={{ height: 12, width: '70%', marginTop: 12, borderRadius: 6 }} />
        </div>
      ))}
    </div>
  )
}
