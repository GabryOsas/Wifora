import { EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { Capture } from '../server/capture.mjs'
import { Session } from '../server/session.mjs'
import { createWifora } from '../server/wifora.mjs'

export const CODE = 'ABC234'

/** A stand-in for wifora-capture.exe that says what the test tells it to. */
export function fakeHelper() {
  const helper = new EventEmitter()
  helper.stdout = new EventEmitter()
  helper.kill = () => (helper.killed = true)
  return helper
}

export async function startWifora(t, { helpers = [], ...session } = {}) {
  const start = () => {
    helpers.push(fakeHelper())
    return helpers.at(-1)
  }
  const wifora = createWifora({
    capture: new Capture({ start, available: true }),
    session: new Session({ code: CODE, graceMs: 80, ...session }),
  })
  const port = await wifora.listen(0, '127.0.0.1')
  t.after(() => wifora.close())
  return { port, helpers, session: wifora.session, url: `http://127.0.0.1:${port}` }
}

/** A WebSocket that remembers what it received: `next(type)` waits for that message. */
export async function connect(port, path = '/signal', origin = `http://127.0.0.1:${port}`) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: origin ? { origin } : {} })
  const received = []
  const waiting = []
  socket.on('message', (data, binary) => {
    received.push(binary ? data : JSON.parse(data))
    for (const check of [...waiting]) check()
  })
  await new Promise((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  const next = (type) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`"${type}" never arrived`)), 2_000)
      const check = () => {
        const index = received.findIndex((message) => message.type === type)
        if (index < 0) return
        clearTimeout(timer)
        waiting.splice(waiting.indexOf(check), 1)
        resolve(received.splice(index, 1)[0])
      }
      waiting.push(check)
      check()
    })
  return {
    socket,
    received,
    next,
    send: (message) => socket.send(JSON.stringify(message)),
    closed: new Promise((resolve) => socket.once('close', resolve)),
  }
}

export async function connectPc(port, live = false) {
  const pc = await connect(port)
  pc.send({ type: 'pc', live })
  return { ...pc, ready: await pc.next('ready') }
}

export async function connectPhone(port, id = 'phone-0001', extra = {}) {
  const phone = await connect(port)
  phone.send({ type: 'join', code: CODE, id, name: 'iPhone', ...extra })
  return phone
}
