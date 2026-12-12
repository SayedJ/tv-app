import React, { useState } from 'react'
import { Crown, Trash2 } from 'lucide-react'
import { useStore, timeAgo } from '../store'

export default function Settings() {
  const profiles = useStore((s) => s.profiles)
  const activeId = useStore((s) => s.activeId)
  const switchProfile = useStore((s) => s.switchProfile)
  const renameProfile = useStore((s) => s.renameProfile)
  const removeProfile = useStore((s) => s.removeProfile)
  const clearHistory = useStore((s) => s.clearHistory)
  const vipUnlocked = useStore((s) => s.vipUnlocked)
  const vipCount = useStore((s) => s.vipCount)
  const unlockVip = useStore((s) => s.unlockVip)
  const lockVip = useStore((s) => s.lockVip)
  const showAll = useStore((s) => s.showAll)
  const setShowAll = useStore((s) => s.setShowAll)
  const checkedAt = useStore((s) => s.checkedAt)
  const toast = useStore((s) => s.toast)

  const [code, setCode] = useState('')
  const [vipMsg, setVipMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  const active = profiles.find((p) => p.id === activeId) || profiles[0]

  const submitVip = async (e) => {
    e.preventDefault()
    setBusy(true); setVipMsg(null)
    try {
      const n = await unlockVip(code.trim())
      setVipMsg({ ok: true, text: `Unlocked ${n} VIP channels.` })
      setCode('')
    } catch (err) {
      setVipMsg({ ok: false, text: err.message })
    } finally { setBusy(false) }
  }

  return (
    <main className="page" style={{ maxWidth: 760 }}>
      <div className="browse-head"><h1>Settings</h1></div>

      <div className="panel">
        <h2>VIP channels</h2>
        {vipUnlocked ? (
          <>
            <p>VIP is unlocked on this device. VIP channels show a gold tag.</p>
            <button className="btn line" onClick={() => { lockVip(); toast('VIP locked on this device') }}>Lock VIP again</button>
          </>
        ) : (
          <>
            <p>{vipCount > 0 ? `There ${vipCount === 1 ? 'is 1 VIP channel' : `are ${vipCount} VIP channels`}. Enter the code from your admin to unlock them.` : 'Enter the code from your admin to unlock VIP channels.'}</p>
            <form onSubmit={submitVip} className="row">
              <input type="text" placeholder="VIP code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
              <button className="btn primary" disabled={!code.trim() || busy}><Crown size={16} />{busy ? 'Checking…' : 'Unlock'}</button>
            </form>
          </>
        )}
        {vipMsg && <div className={`notice ${vipMsg.ok ? 'good' : 'bad'}`} style={{ marginTop: 14 }} role="status">{vipMsg.text}</div>}
      </div>

      <div className="panel">
        <h2>Profiles</h2>
        <p>Favorites and history are kept per profile, on this device only.</p>
        <div className="list">
          {profiles.map((p) => (
            <div key={p.id} className="list-item">
              <span className="avatar" style={{ background: p.color }}>{p.name[0]?.toUpperCase()}</span>
              <input
                type="text"
                defaultValue={p.name}
                aria-label="Profile name"
                maxLength={24}
                style={{ height: 36, background: 'transparent', borderColor: 'transparent', fontWeight: 600 }}
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && (renameProfile(p.id, e.target.value.trim()), toast('Profile renamed'))}
              />
              {p.id === activeId
                ? <span className="q-tag" style={{ whiteSpace: 'nowrap' }}>Watching now</span>
                : <button className="btn sm line" onClick={() => switchProfile(p.id)}>Switch</button>}
              {profiles.length > 1 && (
                <button className="icon-btn" aria-label={`Delete ${p.name}`} onClick={() => confirm(`Delete ${p.name}? Their favorites and history go too.`) && removeProfile(p.id)}>
                  <Trash2 size={17} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn ghost" onClick={() => { clearHistory(); toast(`History cleared for ${active.name}`) }}>Clear {active.name}'s history</button>
        </div>
      </div>

      <div className="panel">
        <h2>Channel list</h2>
        <p>Channels are tested every hour. Last check finished {timeAgo(checkedAt)}.</p>
        <label className="toggle">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show offline and VLC-only channels too
        </label>
      </div>

      <p className="dim" style={{ fontSize: 12, marginTop: 24, lineHeight: 1.6 }}>
        This app only plays links from playlists the admin adds. It doesn't host any streams. Only add playlists you have the right to watch.
      </p>
    </main>
  )
}
