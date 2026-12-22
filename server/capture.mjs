import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'

const HELPER = fileURLToPath(new URL('../capture/wifora-capture.exe', import.meta.url))
const FRAME_BYTES = 8 // two 32-bit float channels
const MAX_WAITING_BYTES = 200 * 1024 // about half a second: older sound is not worth sending
const MAX_QUICK_FAILURES = 5

const startHelper = () => spawn(HELPER, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })

/** Hands the PC page the sound Windows is playing, as raw 48 kHz stereo float samples. */
export class Capture {
  constructor({ start = startHelper, available = process.platform === 'win32' && existsSync(HELPER) } = {}) {
    Object.assign(this, { start, available })
    this.socket = null
    this.helper = null
  }

  connect(socket) {
    this.socket?.close(1000)
    this.socket = socket
    this.failures = 0
    socket.on('error', () => {})
    socket.on('close', () => {
      if (this.socket === socket) this.close()
    })
    if (this.available) this.#run()
    else this.#giveUp()
  }

  #run() {
    this.#stopHelper()
    const helper = this.start()
    const startedAt = Date.now()
    let rest = Buffer.alloc(0)
    this.helper = helper
    helper.stdin?.on('error', () => {})
    helper.stdout.on('data', (chunk) => {
      const data = rest.length ? Buffer.concat([rest, chunk]) : chunk
      const whole = data.length - (data.length % FRAME_BYTES)
      rest = data.subarray(whole)
      if (whole && this.socket?.readyState === WebSocket.OPEN && this.socket.bufferedAmount < MAX_WAITING_BYTES) {
        this.socket.send(data.subarray(0, whole))
      }
    })
    const ended = () => {
      if (this.helper !== helper) return
      this.helper = null
      this.failures = Date.now() - startedAt < 5_000 ? this.failures + 1 : 1
      if (this.failures >= MAX_QUICK_FAILURES) this.#giveUp()
      else this.retry = setTimeout(() => this.#run(), 400)
    }
    helper.once('exit', ended)
    helper.once('error', ended)
  }

  #giveUp() {
    this.socket?.close(4000, 'capture unavailable')
  }

  #stopHelper() {
    clearTimeout(this.retry)
    const helper = this.helper
    this.helper = null
    helper?.kill()
  }

  close() {
    this.#stopHelper()
    const socket = this.socket
    this.socket = null
    socket?.close(1000)
  }
}
