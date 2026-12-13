import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Crown, EyeOff, Eye, RefreshCw, Trash2, LogOut, Plus, Activity } from 'lucide-react'
import { api } from '../api'
import { useStore, pad, timeAgo, STATUS_TEXT } from '../store'
import { Logo, StatusDot } from '../components/ChannelTile'

const SUGGESTED = [
  { name: 'Iran', url: 'https://iptv-org.github.io/iptv/countries/ir.m3u' },
  { name: 'Afghanistan', url: 'https://iptv-org.github.io/iptv/countries/af.m3u' },
  { name: 'Sports (worldwide)', url: 'https://iptv-org.github.io/iptv/categories/sports.m3u' },
  { name: 'Persian language', url: 'https://iptv-org.github.io/iptv/languages/fas.m3u' }
]

function Login({ onDone }) {
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const data = await api.admin(pw)
      onDone(pw, data)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="page" style={{ maxWidth: 440 }}>
      <div className="panel" style={{ marginTop: 40 }}>
        <h2>Admin sign in</h2>
        <p>Admins add playlists, tag VIP channels and run channel checks. Everyone else just watches.</p>
        <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
          <input type="password" placeholder="Admin password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" />
          {error && <div className="notice bad" role="alert">{error}</div>}
          <button className="btn primary" disabled={!pw || busy}>{busy ? 'Checking…' : 'Sign in'}</button>
        </form>
      </div>
    </main>
  )
}

function RelayPanel({ data, adminKey, reload }) {
  const [busy, setBusy] = useState(false)
  const toast = useStore((s) => s.toast)
  const { enabled, usedBytes, limitBytes } = data.relay
  const gb = (b) => (b / 1024 ** 3).toFixed(b < 1024 ** 3 ? 2 : 1)
  const pct = Math.min(100, (usedBytes / limitBytes) * 100)
  const full = usedBytes >= limitBytes

  const toggle = async () => {
    setBusy(true)
    try { await api.setRelay(adminKey, !enabled); await reload(); toast(enabled ? 'Relay turned off' : 'Relay turned on') }
    catch (err) { toast(err.message) } finally { setBusy(false) }
  }

  return (
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
        <div>
          <h2>Relay</h2>
          <p style={{ margin: '0 0 14px', color: 'var(--dust)', fontSize: 14 }}>
            Plays “VLC only” channels on the website by passing them through your server.
            It turns itself off at {gb(limitBytes)} GB a month so your free Vercel account is never paused.
          </p>
        </div>
        <button className={`btn ${enabled ? 'line' : 'primary'}`} onClick={toggle} disabled={busy}>
          {enabled ? 'Turn off' : 'Turn on'}
        </button>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
        <span><strong className="num">{gb(usedBytes)} GB</strong> <span className="muted">of {gb(limitBytes)} GB used this month</span></span>
        <span className={full ? '' : 'muted'} style={full ? { color: 'var(--signal)' } : undefined}>
          {!enabled ? 'Off' : full ? 'Paused until next month' : 'On'}
        </span>
      </div>
      <div className="bar" style={{ marginBottom: 0, marginTop: 8 }} aria-hidden>
        <i style={{ width: `${pct}%`, background: pct > 85 ? 'var(--signal)' : 'var(--firoozeh)' }} />
      </div>
      <p className="dim" style={{ fontSize: 12, margin: '10px 0 0' }}>
        Roughly 1 GB is one hour of HD TV. People watching the same channel share one copy, so it uses less.
      </p>
    </div>
  )
}

function Health({ data, adminKey, reload }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const { stats } = data
  const pct = (n) => `${stats.total ? (n / stats.total) * 100 : 0}%`
  const offline = data.channels.filter((c) => c.code === 3 && !c.hidden).slice(0, 60)

  const run = async () => {
    setBusy(true); setResult(null)
    try {
      const r = await api.checkNow(adminKey)
      setResult({ ok: true, text: `Checked ${r.checked} channels: ${r.ok} working, ${r.blocked} VLC only, ${r.down} offline.` })
      await reload()
    } catch (err) {
      setResult({ ok: false, text: err.message })
    } finally { setBusy(false) }
  }

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{stats.ok.toLocaleString()}</b><span><StatusDot code={1} />Working</span></div>
        <div className="stat"><b>{stats.blocked.toLocaleString()}</b><span><StatusDot code={2} />VLC only</span></div>
        <div className="stat"><b>{stats.down.toLocaleString()}</b><span><StatusDot code={3} />Offline</span></div>
        <div className="stat"><b>{stats.unknown.toLocaleString()}</b><span><StatusDot code={0} />Not checked</span></div>
      </div>
      <div className="bar" aria-hidden>
        <i style={{ width: pct(stats.ok), background: 'var(--firoozeh)' }} />
        <i style={{ width: pct(stats.blocked), background: 'var(--dust)' }} />
        <i style={{ width: pct(stats.down), background: 'var(--signal)' }} />
      </div>

      <RelayPanel data={data} adminKey={adminKey} reload={reload} />

      <div className="panel">
        <h2>Channel checks</h2>
        <p>
          Every channel is tested every hour by a GitHub Action, plus once a day by Vercel as a backup.
          Last results saved {timeAgo(data.checkedAt)}. Offline channels are hidden from viewers automatically.
        </p>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn primary" onClick={run} disabled={busy || !stats.total}>
            <Activity size={16} />{busy ? 'Checking… (up to a minute)' : 'Check 400 channels now'}
          </button>
          <span className="dim" style={{ fontSize: 13 }}>Starts with channels that haven't been checked for the longest time.</span>
        </div>
        {result && <div className={`notice ${result.ok ? 'good' : 'bad'}`} style={{ marginTop: 14 }}>{result.text}</div>}
        <p className="dim" style={{ fontSize: 13, margin: '14px 0 0' }}>
          Checks run from servers in the US and Europe. A channel that only allows viewers in its own country can show as offline here and still play for people there.
        </p>
      </div>

      {offline.length > 0 && (
        <div className="panel">
          <h2>Offline right now</h2>
          <p>Hide a channel if it has been offline for a while and you don't want it in the list.</p>
          <ChannelList items={offline} adminKey={adminKey} reload={reload} />
        </div>
      )}
    </>
  )
}

function ChannelList({ items, adminKey, reload }) {
  const [busyId, setBusyId] = useState('')
  const toast = useStore((s) => s.toast)

  const act = async (id, fn, done) => {
    setBusyId(id)
    try { await fn(); await reload(); toast(done) } catch (err) { toast(err.message) } finally { setBusyId('') }
  }

  return (
    <div className="list">
      {items.map((c) => (
        <div className="list-item" key={c.id}>
          <span className="dim num" style={{ width: 34, fontSize: 13 }}>{pad(c.num)}</span>
          <span className="list-logo"><Logo channel={c} className="dim" /></span>
          <div className="grow">
            <div className="ellipsis" style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
            <div className="row dim" style={{ fontSize: 12, gap: 6 }}>
              <StatusDot code={c.code} />{STATUS_TEXT[c.code]}
              {c.checkedAt ? ` · ${timeAgo(c.checkedAt * 1000)}` : ''}
              {c.urls > 1 && ` · ${c.urls} sources`}
              {c.countryName && ` · ${c.countryName}`}
            </div>
          </div>
          {c.vip && <span className="vip-tag">VIP</span>}
          {c.hidden && <span className="q-tag">Hidden</span>}
          <button className="btn sm ghost" disabled={busyId === c.id} onClick={() => act(c.id, () => api.checkNow(adminKey, [c.id]), 'Checked')}>Test</button>
          <button
            className="btn sm line"
            disabled={busyId === c.id}
            onClick={() => act(c.id, () => api.setVip(adminKey, c.id, !c.vip), c.vip ? 'Removed from VIP' : 'Now VIP only')}
            aria-label={c.vip ? `Remove VIP from ${c.name}` : `Make ${c.name} VIP`}
          >
            <Crown size={14} style={{ color: c.vip ? 'var(--dust)' : 'var(--saffron)' }} />{c.vip ? 'Remove VIP' : 'Make VIP'}
          </button>
          <button
            className="icon-btn"
            disabled={busyId === c.id}
            onClick={() => act(c.id, () => api.setHidden(adminKey, c.id, !c.hidden), c.hidden ? 'Visible again' : 'Hidden from viewers')}
            aria-label={c.hidden ? `Show ${c.name}` : `Hide ${c.name}`}
            title={c.hidden ? 'Show to viewers' : 'Hide from viewers'}
          >
            {c.hidden ? <Eye size={17} /> : <EyeOff size={17} />}
          </button>
        </div>
      ))}
    </div>
  )
}

function Channels({ data, adminKey, reload }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')

  const items = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return data.channels.filter((c) => {
      if (filter === 'vip' && !c.vip) return false
      if (filter === 'hidden' && !c.hidden) return false
      if (filter === 'offline' && c.code !== 3) return false
      const hay = `${c.name} ${c.countryName} ${c.cats.join(' ')} ${c.num}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [data.channels, q, filter])

  return (
    <div className="panel">
      <h2>Channels</h2>
      <p>Search a channel — for example “Varzesh” — and make it VIP. VIP channels are only sent to people who enter the VIP code.</p>
      <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <input type="search" placeholder="Search by name, country, number…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 260px' }} />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 160 }} aria-label="Filter channels">
          <option value="all">All ({data.stats.total})</option>
          <option value="vip">VIP ({data.stats.vip})</option>
          <option value="hidden">Hidden ({data.stats.hidden})</option>
          <option value="offline">Offline ({data.stats.down})</option>
        </select>
      </div>
      {items.length ? (
        <>
          <ChannelList items={items.slice(0, 80)} adminKey={adminKey} reload={reload} />
          {items.length > 80 && <p className="dim" style={{ fontSize: 13, margin: '12px 0 0' }}>Showing 80 of {items.length.toLocaleString()}. Search to narrow it down.</p>}
        </>
      ) : (
        <p className="dim" style={{ margin: 0 }}>No channels match.</p>
      )}
    </div>
  )
}

function PrivatePlaylists({ adminKey }) {
  const [list, setList] = useState(null)
  const [url, setUrl] = useState('')
  const [mode, setMode] = useState('login') // login | link
  const [login, setLogin] = useState({ server: '', username: '', password: '' })
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const loadCatalog = useStore((s) => s.load)
  const setL = (k) => (e) => setLogin((l) => ({ ...l, [k]: e.target.value }))

  const refreshList = useCallback(async () => {
    const d = await api.privateList(adminKey)
    setList(d.playlists)
  }, [adminKey])
  useEffect(() => { refreshList().catch(() => setList([])) }, [refreshList])

  const run = async (key, fn, ok) => {
    setBusy(key); setMsg(null)
    try { const r = await fn(); setMsg({ ok: true, text: ok(r) }); await refreshList(); loadCatalog(true) }
    catch (err) { setMsg({ ok: false, text: err.message }) }
    finally { setBusy('') }
  }

  const added = (r) => `Found ${r.added.toLocaleString()} live channels in ${r.groups} groups. Open “Private playlist” in the menu to see them${r.playlist.xtream !== false ? ', plus Movies and Series' : ''}.`

  return (
    <div className="panel">
      <h2>Private playlist</h2>
      <p>
        For your own subscription. Only you see these channels, and only while signed in here.
        The hourly check never opens them, and they play one at a time through the relay.
      </p>
      <div className="chip-row" style={{ marginBottom: 12 }} role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'login'} className={`chip ${mode === 'login' ? 'on' : ''}`} onClick={() => setMode('login')}>Xtream Codes login</button>
        <button type="button" role="tab" aria-selected={mode === 'link'} className={`chip ${mode === 'link' ? 'on' : ''}`} onClick={() => setMode('link')}>M3U link</button>
      </div>
      {mode === 'login' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            run('add', () => api.addPrivateLogin(adminKey, login.server.trim(), login.username.trim(), login.password.trim()),
              (r) => { setLogin({ server: '', username: '', password: '' }); return added(r) })
          }}
          style={{ display: 'grid', gap: 10 }}
        >
          <input type="url" placeholder="Server URL, e.g. http://example.com" value={login.server} onChange={setL('server')} required autoComplete="off" aria-label="Server URL" />
          <div className="row">
            <input type="text" placeholder="Username" value={login.username} onChange={setL('username')} required autoComplete="off" aria-label="Username" />
            <input type="password" placeholder="Password" value={login.password} onChange={setL('password')} required autoComplete="new-password" aria-label="Password" />
          </div>
          <div><button className="btn primary" disabled={!login.server || !login.username || !login.password || !!busy}>{busy === 'add' ? 'Loading…' : 'Add privately'}</button></div>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); run('add', () => api.addPrivate(adminKey, url.trim()), (r) => { setUrl(''); return added(r) }) }} className="row">
          <input type="url" placeholder="Paste your M3U link" value={url} onChange={(e) => setUrl(e.target.value)} required autoComplete="off" />
          <button className="btn primary" disabled={!url || !!busy}>{busy === 'add' ? 'Loading…' : 'Add privately'}</button>
        </form>
      )}
      {msg && <div className={`notice ${msg.ok ? 'good' : 'bad'}`} style={{ marginTop: 14 }} role="status">{msg.text}</div>}
      {list && list.length > 0 && (
        <div className="list" style={{ marginTop: 14 }}>
          {list.map((p) => (
            <div className="list-item" key={p.id}>
              <div className="grow">
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div className="dim ellipsis" style={{ fontSize: 12 }}>{(p.count || 0).toLocaleString()} live channels · updated {timeAgo(p.updatedAt)} · {p.url}</div>
              </div>
              <a className="btn sm line" href="/browse?view=private">Live TV</a>
              {p.xtream && <a className="btn sm line" href={`/vod/movies?pl=${p.id}`}>Movies</a>}
              {p.xtream && <a className="btn sm line" href={`/vod/series?pl=${p.id}`}>Series</a>}
              <button className="btn sm line" disabled={!!busy} onClick={() => run(p.id, () => api.refreshPrivate(adminKey, p.id), added)}>
                <RefreshCw size={14} />{busy === p.id ? 'Refreshing…' : 'Refresh'}
              </button>
              <button className="icon-btn" disabled={!!busy} aria-label={`Delete ${p.name}`}
                onClick={() => confirm(`Delete “${p.name}”?`) && run(p.id, () => api.deletePrivate(adminKey, p.id), () => 'Private playlist deleted.')}>
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Playlists({ data, adminKey, reload }) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)

  const add = async (u, n) => {
    setBusy('add'); setMsg(null)
    try {
      const r = await api.addPlaylist(adminKey, u, n)
      setMsg({ ok: true, text: `Added ${r.added.toLocaleString()} channels from “${r.playlist.name}”.${r.skippedAdult ? ` Skipped ${r.skippedAdult} adult channels.` : ''} Run a check so viewers only see working ones.` })
      setUrl(''); setName('')
      await reload()
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    } finally { setBusy('') }
  }

  const refresh = async (p) => {
    setBusy(p.id); setMsg(null)
    try {
      const r = await api.refreshPlaylist(adminKey, p.id)
      setMsg({ ok: true, text: `“${p.name}” now has ${r.added.toLocaleString()} channels.` })
      await reload()
    } catch (err) { setMsg({ ok: false, text: err.message }) } finally { setBusy('') }
  }

  const remove = async (p) => {
    if (!confirm(`Delete “${p.name}” and its ${p.count} channels? Viewers lose them right away.`)) return
    setBusy(p.id); setMsg(null)
    try { await api.deletePlaylist(adminKey, p.id); await reload() } catch (err) { setMsg({ ok: false, text: err.message }) } finally { setBusy('') }
  }

  const added = new Set(data.playlists.map((p) => p.url))

  return (
    <>
      <div className="panel">
        <h2>Add a playlist</h2>
        <p>Paste an M3U or M3U8 link. Every profile on every device gets the channels.</p>
        <form onSubmit={(e) => { e.preventDefault(); add(url, name) }} style={{ display: 'grid', gap: 10 }}>
          <input type="url" placeholder="https://example.com/playlist.m3u" value={url} onChange={(e) => setUrl(e.target.value)} required />
          <div className="row">
            <input type="text" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary" disabled={!url || busy === 'add'}>{busy === 'add' ? 'Importing…' : 'Add playlist'}</button>
          </div>
        </form>
        <div className="chip-row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
          <span className="dim" style={{ fontSize: 13, alignSelf: 'center' }}>Quick add from iptv-org:</span>
          {SUGGESTED.filter((s) => !added.has(s.url)).map((s) => (
            <button key={s.url} className="chip" disabled={!!busy} onClick={() => add(s.url, s.name)}><Plus size={14} />{s.name}</button>
          ))}
        </div>
        {msg && <div className={`notice ${msg.ok ? 'good' : 'bad'}`} style={{ marginTop: 14 }} role="status">{msg.text}</div>}
      </div>

      <div className="panel">
        <h2>Playlists</h2>
        {data.playlists.length === 0 ? (
          <p style={{ margin: 0 }}>No playlists yet. Add one above.</p>
        ) : (
          <div className="list" style={{ marginTop: 12 }}>
            {data.playlists.map((p) => (
              <div className="list-item" key={p.id}>
                <div className="grow">
                  <div style={{ fontWeight: 600 }}>{p.name}</div>
                  <div className="dim ellipsis" style={{ fontSize: 12 }}>{p.count?.toLocaleString()} channels · updated {timeAgo(p.updatedAt)} · {p.url}</div>
                </div>
                <button className="btn sm line" onClick={() => refresh(p)} disabled={!!busy}><RefreshCw size={14} />{busy === p.id ? 'Refreshing…' : 'Refresh'}</button>
                <button className="icon-btn" onClick={() => remove(p)} disabled={!!busy} aria-label={`Delete ${p.name}`}><Trash2 size={17} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

function VipSettings({ data, adminKey, reload }) {
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState(null)
  const save = async (e) => {
    e.preventDefault()
    try { await api.setVipCode(adminKey, code.trim()); setMsg({ ok: true, text: 'VIP code changed. Share the new code with your VIP viewers.' }); setCode(''); await reload() }
    catch (err) { setMsg({ ok: false, text: err.message }) }
  }
  return (
    <div className="panel">
      <h2>VIP code</h2>
      <p>Viewers enter this code in Settings to unlock VIP channels. Changing it locks out everyone using the old code.</p>
      <div className="notice" style={{ marginBottom: 14 }}>
        Current code: <strong>{data.vipCode || 'not set yet'}</strong> · {data.stats.vip} VIP channels
      </div>
      <form onSubmit={save} className="row">
        <input type="text" placeholder="New VIP code (4+ characters)" value={code} onChange={(e) => setCode(e.target.value)} minLength={4} />
        <button className="btn primary" disabled={code.trim().length < 4}>Save code</button>
      </form>
      {msg && <div className={`notice ${msg.ok ? 'good' : 'bad'}`} style={{ marginTop: 14 }}>{msg.text}</div>}
    </div>
  )
}

export default function Admin() {
  const adminKey = useStore((s) => s.adminKey)
  const setAdminKey = useStore((s) => s.setAdminKey)
  const loadCatalog = useStore((s) => s.load)
  const [data, setData] = useState(null)
  const [tab, setTab] = useState('health')
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    const d = await api.admin(adminKey)
    setData(d)
    loadCatalog(true)
  }, [adminKey, loadCatalog])

  useEffect(() => {
    if (!adminKey) return
    api.admin(adminKey).then((d) => {
      setData(d)
      if (!d.playlists.length) setTab('playlists')
    }).catch((err) => {
      if (err.status === 401) setAdminKey('')
      else setError(err.message)
    })
  }, [adminKey, setAdminKey])

  if (!adminKey) return <Login onDone={(key, d) => { setAdminKey(key); setData(d); if (!d.playlists.length) setTab('playlists') }} />
  if (error) return <main className="page"><div className="empty"><h2>Admin didn't load</h2><p>{error}</p></div></main>
  if (!data) return <main className="page"><div className="skeleton" style={{ height: 300, borderRadius: 16, marginTop: 20 }} /></main>

  const props = { data, adminKey, reload }

  return (
    <main className="page" style={{ maxWidth: 1000 }}>
      <div className="browse-head">
        <div>
          <h1>Admin</h1>
          <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>
            {data.stats.total.toLocaleString()} channels from {data.playlists.length} playlist{data.playlists.length === 1 ? '' : 's'}
          </div>
        </div>
        <button className="btn ghost" onClick={() => setAdminKey('')}><LogOut size={16} />Sign out</button>
      </div>
      <div className="tabs" role="tablist">
        {[['health', 'Health'], ['playlists', 'Playlists'], ['channels', 'Channels & VIP'], ['vip', 'VIP code']].map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'health' && <Health {...props} />}
      {tab === 'playlists' && <><Playlists {...props} /><div style={{ height: 16 }} /><PrivatePlaylists adminKey={adminKey} /></>}
      {tab === 'channels' && <Channels {...props} />}
      {tab === 'vip' && <VipSettings {...props} />}
    </main>
  )
}
