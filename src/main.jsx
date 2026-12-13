import React, { Suspense, lazy, useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom'
import './styles/app.css'
import { useStore } from './store'
import Shell from './components/Shell'
import Home from './screens/Home'
import Browse from './screens/Browse'
const Watch = lazy(() => import('./screens/Watch'))
const Admin = lazy(() => import('./screens/Admin'))
const VodList = lazy(() => import('./screens/Vod').then((m) => ({ default: m.VodList })))
const VodDetail = lazy(() => import('./screens/Vod').then((m) => ({ default: m.VodDetail })))
const VodPlay = lazy(() => import('./screens/Vod').then((m) => ({ default: m.VodPlay })))
import Settings from './screens/Settings'

function Toast() {
  const text = useStore((s) => s.toastText)
  return text ? <div className="toast" role="status">{text}</div> : null
}

function NotFound() {
  return (
    <main className="page"><div className="empty"><h2>Page not found</h2><p>That link doesn't go anywhere.</p><a className="btn primary" href="/">Go home</a></div></main>
  )
}

function App() {
  const load = useStore((s) => s.load)
  const location = useLocation()

  useEffect(() => {
    load()
    // Pick up new check results while the app stays open
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 10 * 60 * 1000)
    return () => clearInterval(t)
  }, [load])

  if (location.pathname.startsWith('/watch/') || location.pathname === '/vod/play') {
    return (
      <>
        <Suspense fallback={<div className="player"><div className="stage"><div className="spinner" /></div></div>}>
          <Routes><Route path="/watch/:id" element={<Watch />} /><Route path="/vod/play" element={<VodPlay />} /></Routes>
        </Suspense>
        <Toast />
      </>
    )
  }

  return (
    <Shell>
      <Suspense fallback={<main className="page"><div className="skeleton" style={{ height: 300, borderRadius: 16, marginTop: 20 }} /></main>}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/browse" element={<Browse />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/vod/movies" element={<VodList kind="movies" />} />
        <Route path="/vod/series" element={<VodList kind="series" />} />
        <Route path="/vod/:kind/:id" element={<VodDetail />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      <Toast />
    </Shell>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </React.StrictMode>
)
