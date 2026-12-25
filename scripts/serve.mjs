// Serves dist/ over HTTP so the built site can be checked the way it is
// actually deployed, including the redirects in vercel.json.
//
//   npm run serve
//
// Opening the files directly does not work: pages reference /site.css, /site.js
// and each other by absolute path.
//
// /api/submit-review is not available here; it runs on Vercel only.

import {createServer} from 'node:http'
import {readFile, stat} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {loadRedirects, matchRedirect} from './lib/redirects.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(root, 'dist')
const PORT = Number(process.env.PORT) || 4321
const redirects = await loadRedirects(path.join(root, 'vercel.json'))

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
}

const serve = async (response, filePath, status = 200) => {
  const body = await readFile(filePath)
  response.writeHead(status, {
    'Content-Type': TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  })
  response.end(body)
}

createServer(async (request, response) => {
  let requested, search
  try {
    const url = new URL(request.url, 'http://localhost')
    requested = decodeURIComponent(url.pathname)
    search = url.search
  } catch {
    response.writeHead(400).end('Bad request')
    return
  }

  const redirect = matchRedirect(redirects, requested)
  if (redirect) {
    response.writeHead(redirect.status, {Location: encodeURI(redirect.location) + search}).end()
    return
  }

  let target = path.join(DIST, requested)

  // Keep traversal inside dist.
  if (target !== DIST && !target.startsWith(DIST + path.sep)) {
    response.writeHead(403).end('Forbidden')
    return
  }

  try {
    if ((await stat(target)).isDirectory()) target = path.join(target, 'index.html')
    await serve(response, target)
  } catch {
    try {
      await serve(response, path.join(DIST, '404.html'), 404)
    } catch {
      response.writeHead(404, {'Content-Type': 'text/plain'}).end('Not found')
    }
  }
}).listen(PORT, () => {
  console.log(`dist/ is being served at http://localhost:${PORT}`)
})
