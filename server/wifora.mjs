import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { WebSocketServer } from 'ws'
import { Capture } from './capture.mjs'
import { createHttpHandler } from './http.mjs'
import { isThisPc, isTrusted, plainIp } from './network.mjs'
import { Session } from './session.mjs'

const HEARTBEAT_MS = 8_000

/** The whole server: pages over HTTP, introductions on /signal, PC sound on /capture. */
export function createWifora({ capture = new Capture(), session = new Session(), certificate } = {}) {
  const handler = createHttpHandler({ session, capture, secure: Boolean(certificate) })
  const server = certificate
    ? createSecureServer({ cert: readFileSync(certificate.cert), key: readFileSync(certificate.key) }, handler)
    : createServer(handler)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })

  server.on('upgrade', (request, connection, head) => {
    const { pathname } = new URL(request.url, 'http://wifora')
    const allowed = request.headers.origin && isTrusted(request)
    const known = pathname === '/signal' || (pathname === '/capture' && isThisPc(request))
    if (!allowed || !known) return connection.destroy()
    sockets.handleUpgrade(request, connection, head, (socket) => {
      socket.alive = true
      socket.on('pong', () => (socket.alive = true))
      if (pathname === '/capture') return capture.connect(socket)
      session.connect(socket, {
        ip: plainIp(connection.remoteAddress),
        localIp: plainIp(connection.localAddress),
        isPc: isThisPc(request),
      })
    })
  })

  // A phone that walks out of range never says goodbye: two missed beats and it is gone.
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!socket.alive) socket.terminate()
      socket.alive = false
      socket.ping()
    }
  }, HEARTBEAT_MS)
  heartbeat.unref()

  return {
    session,
    listen: (port, host = '0.0.0.0') =>
      new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => {
          server.off('error', reject)
          resolve(server.address().port)
        })
      }),
    close: () => {
      clearInterval(heartbeat)
      capture.close()
      session.close()
      for (const socket of sockets.clients) socket.terminate()
      return new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      })
    },
  }
}
