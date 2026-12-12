// Local server: serves the built app (dist/) and runs the /api routes
// against files in .data/ instead of Vercel Blob.
//   npm run build && ADMIN_PASSWORD=test node scripts/dev-server.mjs
// Then open http://localhost:4000

import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { join, extname, resolve } from 'node:path'

process.env.LOCAL_DATA_DIR ||= resolve('.data')
process.env.ADMIN_PASSWORD ||= 'test'
process.env.CHECK_SECRET ||= 'local-check'

const PORT = Number(process.env.PORT || 4000)
const DIST = resolve('dist')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.m3u': 'audio/x-mpegurl' }

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)

  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5).replace(/[^a-z-]/g, '')
    try {
      const mod = await import(`../api/${name}.js`)
      return await mod.default(req, res)
    } catch (err) {
      if (err.code === 'ERR_MODULE_NOT_FOUND') { res.statusCode = 404; return res.end('{"error":"Not found"}') }
      console.error(err); res.statusCode = 500; return res.end('{"error":"Server error"}')
    }
  }

  let file = join(DIST, url.pathname)
  try { if (!(await stat(file)).isFile()) throw 0 } catch { file = join(DIST, 'index.html') }
  res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream')
  res.end(await readFile(file))
}).listen(PORT, () => console.log(`http://localhost:${PORT}  (admin password: ${process.env.ADMIN_PASSWORD})`))
