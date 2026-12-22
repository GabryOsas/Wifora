/**
 * Two real Chrome tabs, PC and phone, joined by a pretend Wi-Fi that loses packets.
 * Chrome is driven through its own debugging protocol, so no library is needed.
 */
import { spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
]
export const findChrome = () => CHROME_PATHS.find((path) => path && existsSync(path))

/** Seeded, so that every run loses the same packets. */
function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const FULL_MS = 250 // a router keeps about this much before throwing packets away

/**
 * The pretend Wi-Fi: `loss` is the share of packets lost. With `outage` they are not lost one by one: everything is,
 * for that long on average, as happens when something covers the signal.
 * With `freeze` it also stops for that long about once a second and then delivers everything together, as real Wi-Fi
 * does when the air is busy. `jitterMs` is a random delay on top, on average. `kbps` is how much fits through it.
 */
export class LossyLink {
  constructor({ ip, loss = 0, outage = 0, delayMs = 4, jitterMs = 0, freeze = 0, kbps = 0, seed = 1 }) {
    Object.assign(this, { ip, loss, outage, delayMs, jitterMs, freeze, kbps })
    this.frozenUntil = 0
    this.nextFreeze = Date.now() + 1_000
    this.busyUntil = 0
    this.random = seededRandom(seed)
    this.outageRandom = seededRandom(seed + 100)
    this.bad = false
    this.changesAt = 0
    this.stats = { forwarded: 0, dropped: 0 }
    this.sides = { pc: { address: null }, phone: { address: null } }
    for (const [name, side] of Object.entries(this.sides)) {
      side.socket = createSocket('udp4')
      side.socket.on('error', () => {})
      side.socket.on('message', (data, from) => {
        side.address = { ip: from.address, port: from.port }
        this.#forward(data, name === 'pc' ? this.sides.phone : this.sides.pc)
      })
    }
  }

  async open() {
    await Promise.all(Object.values(this.sides).map(({ socket }) => new Promise((ok) => socket.bind(0, '0.0.0.0', ok))))
    return this
  }

  /** `side` is about to reach `target`: it gets the address of the pretend Wi-Fi instead. */
  route(side, target) {
    this.sides[side === 'pc' ? 'phone' : 'pc'].address = target
    return { ip: this.ip, port: this.sides[side].socket.address().port }
  }

  #lost() {
    if (!this.outage) return this.random() < this.loss
    while (this.loss && Date.now() >= this.changesAt) {
      this.bad = !this.bad
      const average = this.bad ? this.outage : (this.outage * (1 - this.loss)) / this.loss
      this.changesAt = (this.changesAt || Date.now()) + average * Math.min(3, -Math.log(1 - this.outageRandom()))
    }
    return this.bad
  }

  /** Packets never overtake each other: on Wi-Fi a late one holds back those behind it. */
  #delay(bytes) {
    const now = Date.now()
    if (this.freeze && now >= this.nextFreeze) {
      this.frozenUntil = now + this.freeze * (0.5 + this.random())
      this.nextFreeze = this.frozenUntil + 1_000 * (0.4 + 1.2 * this.random())
    }
    const jitter = this.jitterMs ? -Math.log(1 - this.random()) * this.jitterMs : 0
    this.busyUntil = Math.max(this.busyUntil, now + this.delayMs + jitter, this.frozenUntil)
    if (this.kbps) this.busyUntil += ((bytes + 28) * 8) / this.kbps
    return this.busyUntil - now
  }

  #forward(data, to) {
    if (!to.address) return
    const full = this.kbps && this.busyUntil - Date.now() > FULL_MS
    if (this.#lost() || full) return void this.stats.dropped++
    this.stats.forwarded++
    setTimeout(() => {
      try {
        to.socket.send(data, to.address.port, to.address.ip)
      } catch {}
    }, this.#delay(data.length))
  }

  close() {
    for (const { socket } of Object.values(this.sides)) socket.close()
  }
}

/** Runs inside the pages: sends every WebRTC connection through the pretend Wi-Fi. */
function patchPage(side) {
  window.__peers = []
  const waiting = new Map()
  let next = 0
  window.__routed = (id, address) => waiting.get(id)?.(address)
  const route = (ip, port) =>
    new Promise((resolve) => {
      waiting.set(++next, resolve)
      window.__route(JSON.stringify({ id: next, side, ip, port }))
    })
  const rewrite = async (line) => {
    const part = line.split(' ')
    if (part[2]?.toLowerCase() !== 'udp' || part[4].includes(':') || part[4].endsWith('.local')) return null
    const address = await route(part[4], Number(part[5]))
    part[4] = address.ip
    part[5] = address.port
    return part.join(' ')
  }
  const Native = window.RTCPeerConnection
  window.RTCPeerConnection = class extends Native {
    constructor(...args) {
      super(...args)
      window.__peers.push(this)
    }
    async setRemoteDescription(description) {
      let used = false
      const lines = []
      for (const line of description.sdp.split('\r\n')) {
        if (!line.startsWith('a=candidate:')) lines.push(line)
        else if (!used) {
          const changed = await rewrite(line)
          if (changed) {
            used = true
            lines.push(changed)
          }
        }
      }
      return super.setRemoteDescription({ type: description.type, sdp: lines.join('\r\n') })
    }
    async addIceCandidate(candidate) {
      if (!candidate?.candidate || this.__used) return
      const changed = await rewrite(candidate.candidate)
      if (!changed) return
      this.__used = true
      return super.addIceCandidate({ ...candidate, candidate: changed })
    }
  }
}

export class Browser {
  static async launch({ headless = true, args = [] } = {}) {
    const browser = new Browser()
    browser.profile = mkdtempSync(join(tmpdir(), 'wifora-test-'))
    browser.process = spawn(
      findChrome(),
      [
        ...(headless ? ['--headless=new'] : []),
        '--remote-debugging-port=0',
        `--user-data-dir=${browser.profile}`,
        '--no-first-run',
        '--disable-gpu',
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-features=WebRtcHideLocalIpsWithMdns',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        ...args,
        'about:blank',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    )
    const url = await new Promise((resolve, reject) => {
      let text = ''
      const timer = setTimeout(() => reject(new Error('Chrome did not start')), 15_000)
      browser.process.stderr.on('data', (chunk) => {
        text += chunk
        const match = text.match(/ws:\/\/\S+/)
        if (match) {
          clearTimeout(timer)
          resolve(match[0])
        }
      })
    })
    browser.socket = new WebSocket(url)
    await new Promise((resolve) => (browser.socket.onopen = resolve))
    browser.pending = new Map()
    browser.listeners = new Set()
    browser.next = 0
    browser.socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.id) {
        const { resolve, reject } = browser.pending.get(message.id)
        browser.pending.delete(message.id)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result)
      } else for (const listener of browser.listeners) listener(message)
    }
    return browser
  }

  send(method, params = {}, sessionId) {
    const id = ++this.next
    this.socket.send(JSON.stringify({ id, method, params, sessionId }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }

  /** Opens a tab; with `link`, its WebRTC goes through the pretend Wi-Fi. */
  async open(url, { side, link, width = 1280, height = 800, mobile = false, dark = false } = {}) {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true })
    const page = {
      errors: [],
      send: (method, params) => this.send(method, params, sessionId),
      evaluate: async (expression) => {
        const { result, exceptionDetails } = await page.send('Runtime.evaluate', {
          expression,
          awaitPromise: true,
          returnByValue: true,
          userGesture: true,
        })
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
        return result.value
      },
      waitFor: async (expression, ms = 10_000) => {
        for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
          const value = await page.evaluate(expression).catch(() => null)
          if (value) return value
        }
        throw new Error(`Timed out waiting for: ${expression}`)
      },
      screenshot: async () =>
        Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
    }
    this.listeners.add((message) => {
      if (message.sessionId !== sessionId) return
      if (message.method === 'Runtime.exceptionThrown')
        page.errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
      if (message.method === 'Runtime.bindingCalled' && link) {
        const { id, side: from, ip, port } = JSON.parse(message.params.payload)
        page.evaluate(`window.__routed(${id}, ${JSON.stringify(link.route(from, { ip, port }))})`)
      }
    })
    await Promise.all([page.send('Runtime.enable'), page.send('Page.enable')])
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile })
    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
    })
    if (link) {
      await page.send('Runtime.addBinding', { name: '__route' })
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${patchPage})(${JSON.stringify(side)})` })
    }
    await page.send('Page.navigate', { url })
    await page.waitFor(`document.readyState === 'complete' && location.href !== 'about:blank'`)
    return page
  }

  async close() {
    const gone = new Promise((resolve) => this.process.once('exit', resolve))
    this.send('Browser.close').catch(() => {})
    await Promise.race([gone, sleep(3000)])
    this.process.kill()
    await sleep(200)
    try {
      rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {}
  }
}
