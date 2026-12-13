// Browser-side API client.

async function call(path, { method = 'GET', body, admin, vip } = {}) {
  const headers = {}
  if (body) headers['content-type'] = 'application/json'
  if (admin) headers['x-admin-key'] = admin
  if (vip) headers['x-vip-code'] = vip

  let res
  try {
    res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  } catch {
    throw new Error('No connection. Check your internet and try again.')
  }

  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`)
    err.status = res.status
    throw err
  }
  return data
}

export const api = {
  catalog: (bust) => call(`/api/catalog${bust ? `?t=${Date.now()}` : ''}`),
  vipChannels: (code) => call('/api/vip', { vip: code }),

  // admin
  admin: (key) => call('/api/admin', { admin: key }),
  setRelay: (key, on) => call('/api/admin', { method: 'POST', admin: key, body: { action: on ? 'relay-on' : 'relay-off' } }),
  setHidden: (key, id, hide) => call('/api/admin', { method: 'POST', admin: key, body: { action: hide ? 'hide' : 'show', id } }),
  setVip: (key, id, vip) => call('/api/vip', { method: 'POST', admin: key, body: { id, vip } }),
  setVipCode: (key, code) => call('/api/vip', { method: 'PUT', admin: key, body: { code } }),
  addPlaylist: (key, url, name) => call('/api/playlists', { method: 'POST', admin: key, body: { url, name } }),
  refreshPlaylist: (key, id) => call('/api/playlists', { method: 'PATCH', admin: key, body: { id } }),
  deletePlaylist: (key, id) => call(`/api/playlists?id=${encodeURIComponent(id)}`, { method: 'DELETE', admin: key }),
  privateList: (key) => call('/api/private', { admin: key }),
  addPrivate: (key, url, name) => call('/api/private', { method: 'POST', admin: key, body: { url, name } }),
  addPrivateLogin: (key, server, username, password) => call('/api/private', { method: 'POST', admin: key, body: { server, username, password } }),
  xtream: (key, params) => call(`/api/xtream?${new URLSearchParams(params)}`, { admin: key }),
  refreshPrivate: (key, id) => call('/api/private', { method: 'PATCH', admin: key, body: { id } }),
  deletePrivate: (key, id) => call(`/api/private?id=${encodeURIComponent(id)}`, { method: 'DELETE', admin: key }),
  checkNow: (key, ids) => call('/api/check', { method: 'POST', admin: key, body: ids ? { ids } : {} })
}
