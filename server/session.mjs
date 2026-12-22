import { randomInt } from 'node:crypto'
import { WebSocket } from 'ws'

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_PHONES = 8
const MAX_WRONG_CODES = 8
const WRONG_CODE_WINDOW_MS = 30_000

export const newCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')

const send = (socket, message) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

/**
 * Browsers hide their address behind a random "xxxx.local" name that many routers cannot resolve.
 * The server knows the real address, so it adds it next to the hidden one.
 */
export function revealAddress(sdp, ip) {
  return sdp.replace(/^(a=candidate:\S+ \d+ udp \d+ )\S+\.local( .*)$/gim, `$&\r\n$1${ip}$2`)
}

/**
 * One PC, one broadcast, up to eight phones. The server only introduces them to each other:
 * the sound then goes straight from the PC to each phone.
 */
export class Session {
  constructor({ code = newCode(), graceMs = 5_000, log = () => {} } = {}) {
    Object.assign(this, { code, graceMs, log })
    this.pc = null
    this.live = false
    this.phones = new Map()
    this.wrongCodes = new Map()
  }

  /** `client` is { ip, localIp, isPc }: who is calling and which of our addresses they used. */
  connect(socket, client) {
    socket.client = client
    socket.on('error', () => {})
    socket.on('message', (raw) => {
      let message
      try {
        message = JSON.parse(raw)
      } catch {
        return socket.close(1003)
      }
      if (message?.type === 'pc' && client.isPc) this.#pcArrived(socket, message)
      else if (message?.type === 'join') this.#phoneArrived(socket, message)
      else if (socket === this.pc) this.#fromPc(message)
      else if (socket.phone) this.#fromPhone(socket.phone, message)
    })
    socket.on('close', (code) => this.#closed(socket, code))
  }

  #pcArrived(socket, { live }) {
    clearTimeout(this.pcTimer)
    const previous = this.pc
    this.pc = socket
    if (previous && previous !== socket) {
      send(previous, { type: 'replaced' })
      previous.close(1000)
    }
    this.#setLive(Boolean(live))
    send(socket, { type: 'ready', phones: [...this.phones.values()].map(({ id, name }) => ({ id, name })) })
  }

  #phoneArrived(socket, { code, id, name, connected }) {
    if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) return socket.close(1003)
    if (this.#tooManyTries(socket.client.ip)) return this.#refuse(socket, 'slow-down')
    if (String(code).toUpperCase() !== this.code) {
      this.#countWrongCode(socket.client.ip)
      return this.#refuse(socket, 'wrong-code')
    }
    const known = this.phones.get(id)
    if (!known && this.phones.size >= MAX_PHONES) return this.#refuse(socket, 'full')
    clearTimeout(known?.timer)

    const phone = { id, socket, name: String(name || 'Phone').slice(0, 40) }
    this.phones.set(id, phone)
    socket.phone = phone
    if (known && known.socket !== socket) known.socket.close(1000)
    this.log(`+ ${phone.name}`)
    send(socket, { type: 'joined', live: this.live })
    send(this.pc, { type: 'phone-joined', id, name: phone.name, connected: Boolean(connected) })
  }

  #fromPc({ type, to, sdp, ms, count, live }) {
    if (type === 'live') return this.#setLive(Boolean(live))
    const phone = this.phones.get(to)
    if (!phone) return
    if (type === 'offer' && typeof sdp === 'string') {
      send(phone.socket, { type, sdp: revealAddress(sdp, phone.socket.client.localIp) })
    } else if (type === 'buffer' && Number.isFinite(ms)) {
      send(phone.socket, { type, ms })
    } else if (type === 'recovered' && Number.isFinite(count)) {
      send(phone.socket, { type, count })
    } else if (type === 'remove') {
      send(phone.socket, { type: 'removed' })
      this.#forget(phone)
    }
  }

  #fromPhone(phone, message) {
    if (message.type === 'answer' && typeof message.sdp === 'string') {
      send(this.pc, { type: 'answer', from: phone.id, sdp: revealAddress(message.sdp, phone.socket.client.ip) })
    } else if (message.type === 'stats') {
      send(this.pc, { ...message, from: phone.id })
    } else if (message.type === 'leave') {
      this.#forget(phone)
    }
  }

  #setLive(live) {
    if (this.live === live) return
    this.live = live
    for (const { socket } of this.phones.values()) send(socket, { type: 'live', live })
  }

  /** A closed page leaves at once; a dropped network gets a few seconds to come back. */
  #closed(socket, code) {
    const wait = code === 1000 || code === 1001 ? 0 : this.graceMs
    if (socket === this.pc) {
      this.pcTimer = setTimeout(() => {
        if (this.pc !== socket) return
        this.pc = null
        this.#setLive(false)
      }, wait)
    } else if (this.phones.get(socket.phone?.id) === socket.phone && socket.phone) {
      socket.phone.timer = setTimeout(() => this.#forget(socket.phone), wait)
    }
  }

  #forget(phone) {
    if (this.phones.get(phone.id) !== phone) return
    clearTimeout(phone.timer)
    this.phones.delete(phone.id)
    phone.socket.close(1000)
    this.log(`- ${phone.name}`)
    send(this.pc, { type: 'phone-left', id: phone.id })
  }

  #refuse(socket, reason) {
    send(socket, { type: 'refused', reason })
    socket.close(1000)
  }

  #tooManyTries(ip) {
    const entry = this.wrongCodes.get(ip)
    if (entry && Date.now() > entry.until) this.wrongCodes.delete(ip)
    return (this.wrongCodes.get(ip)?.count ?? 0) >= MAX_WRONG_CODES
  }

  #countWrongCode(ip) {
    const entry = this.wrongCodes.get(ip) ?? { count: 0, until: Date.now() + WRONG_CODE_WINDOW_MS }
    entry.count++
    this.wrongCodes.set(ip, entry)
  }

  close() {
    clearTimeout(this.pcTimer)
    for (const phone of this.phones.values()) clearTimeout(phone.timer)
    this.phones.clear()
  }
}
