import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isThisPc, isTrusted, rankedAddresses } from './network.mjs'
import { drawQr } from './qr.mjs'

const WEB = fileURLToPath(new URL('../web', import.meta.url))
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}
const HEADERS = {
  'content-security-policy':
    "default-src 'self'; connect-src 'self' ws: wss:; media-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-cache',
}
// Addresses used by Wifora 1: old bookmarks must keep working.
const OLD_PAGES = new Set(['/host.html', '/listen.html', '/control.html', '/index.html'])

/** Pages, plus the two answers only this PC may ask for: the pairing details and the QR code. */
export function createHttpHandler({ session, capture, secure }) {
  return async (request, response) => {
    const reply = (status, type, body, extra) => {
      response.writeHead(status, { ...HEADERS, 'content-type': type, ...extra })
      response.end(request.method === 'HEAD' ? undefined : body)
    }
    if (!isTrusted(request)) return reply(403, 'text/plain', 'Forbidden')
    if (!['GET', 'HEAD'].includes(request.method)) return reply(405, 'text/plain', 'Method not allowed')

    const url = new URL(request.url, 'http://wifora')
    const thisPc = isThisPc(request)

    if (url.pathname.startsWith('/api/')) {
      if (!thisPc) return reply(403, 'text/plain', 'Forbidden')
      const addresses = await rankedAddresses()
      const links = addresses.map((ip) => {
        const address = `${secure ? 'https://' : ''}${ip}:${request.socket.localPort}`
        return { ip, address, url: `${secure ? '' : 'http://'}${address}/#${session.code}` }
      })
      if (url.pathname === '/api/info') {
        const info = { app: 'wifora', code: session.code, nativeCapture: capture.available, links }
        return reply(200, 'application/json', JSON.stringify(info), { 'cache-control': 'no-store' })
      }
      const link = links.find(({ ip }) => ip === url.searchParams.get('ip')) ?? links[0]
      if (url.pathname === '/api/qr.svg' && link) {
        return reply(200, 'image/svg+xml', drawQr(link.url), { 'cache-control': 'no-store' })
      }
      return reply(404, 'text/plain', 'Not found')
    }

    if (OLD_PAGES.has(url.pathname)) return reply(302, 'text/plain', '', { location: '/' })

    let path = url.pathname
    if (path === '/') path = thisPc ? '/pc/index.html' : '/phone/index.html'
    if (path === '/phone') path = '/phone/index.html'
    const file = resolve(WEB, `.${path}`)
    if (!file.startsWith(WEB + sep)) return reply(403, 'text/plain', 'Forbidden')
    try {
      reply(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file))
    } catch {
      reply(404, 'text/plain', 'Not found')
    }
  }
}
