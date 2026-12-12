import React, { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { useStore } from '../store'

export default function ProfileModal({ onClose }) {
  const profiles = useStore((s) => s.profiles)
  const activeId = useStore((s) => s.activeId)
  const switchProfile = useStore((s) => s.switchProfile)
  const addProfile = useStore((s) => s.addProfile)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const pick = (id) => { switchProfile(id); onClose() }
  const create = (e) => {
    e.preventDefault()
    if (!name.trim()) return
    addProfile(name.trim().slice(0, 24))
    onClose()
  }

  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="who-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="who-title">Who's watching?</h2>
        <div className="profile-grid">
          {profiles.map((p) => (
            <button key={p.id} className={`profile-pick ${p.id === activeId ? 'on' : ''}`} onClick={() => pick(p.id)}>
              <span className="avatar" style={{ background: p.color }}>{p.name[0]?.toUpperCase()}</span>
              <span style={{ fontWeight: 600, fontSize: 14 }} className="ellipsis">{p.name}</span>
            </button>
          ))}
          {!adding && profiles.length < 8 && (
            <button className="profile-pick" onClick={() => setAdding(true)}>
              <span className="avatar" style={{ background: 'var(--tile)', color: 'var(--dust)', border: '1px dashed var(--grout)' }}><Plus size={22} /></span>
              <span className="muted" style={{ fontSize: 14 }}>Add profile</span>
            </button>
          )}
        </div>
        {adding && (
          <form onSubmit={create} className="row">
            <input type="text" autoFocus placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
            <button className="btn primary" type="submit" disabled={!name.trim()}>Add</button>
          </form>
        )}
        <p className="dim" style={{ fontSize: 13, margin: '16px 0 0' }}>
          Each profile keeps its own favorites and history on this device.
        </p>
      </div>
    </div>
  )
}
