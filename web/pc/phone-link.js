import { describeLocally } from '/shared/link.js'
import { Protection } from './protection.js'

/** The direct connection that carries the sound from this PC to one phone. */
export class PhoneLink {
  constructor({ id, name, mode, send, onChange }) {
    Object.assign(this, { id, name, send, onChange })
    this.protection = new Protection(mode)
    this.state = 'connecting'
    this.stats = {}
  }

  async open(track, stream) {
    this.#dropPeer()
    this.reopen = () => this.open(track, stream)
    this.state = 'connecting'
    const peer = new RTCPeerConnection()
    this.peer = peer
    peer.onconnectionstatechange = () => {
      if (peer !== this.peer) return
      clearTimeout(this.repair)
      if (peer.connectionState === 'connected') {
        this.state = 'playing'
        this.copier?.postMessage({ holdMs: this.protection.fill() })
      } else if (['disconnected', 'failed'].includes(peer.connectionState)) {
        this.state = 'connecting'
        this.repair = setTimeout(this.reopen, peer.connectionState === 'failed' ? 0 : 3_000)
      }
      this.onChange()
    }

    const transceiver = peer.addTransceiver(track, { direction: 'sendonly', streams: [stream] })
    this.sender = transceiver.sender
    const codecs = RTCRtpReceiver.getCapabilities('audio').codecs
    const rank = ({ mimeType }) => ['audio/red', 'audio/opus'].indexOf(mimeType.toLowerCase())
    const wanted = codecs.filter((codec) => rank(codec) >= 0).sort((a, b) => rank(a) - rank(b))
    try {
      transceiver.setCodecPreferences(wanted)
      this.copier = new Worker('/pc/red-worker.js', { type: 'module' })
      this.sender.transform = new RTCRtpScriptTransform(this.copier)
    } catch {
      // Without copies the sound still arrives: lost packets are only requested again.
    }
    await this.#applyProtection()
    const sdp = await describeLocally(peer, await peer.createOffer())
    if (peer === this.peer) this.send({ type: 'offer', to: this.id, sdp })
  }

  async answered(sdp) {
    if (this.peer?.signalingState !== 'have-local-offer') return
    this.answer = sdp
    await this.#acceptAnswer()
    await this.#applyProtection()
  }

  /** The length of the packets is written in the answer: changing it here needs nothing from the phone. */
  #acceptAnswer() {
    const [, first] = this.answer.match(/^m=audio \d+ \S+ (\d+)/m) ?? []
    this.copier?.postMessage({ on: new RegExp(`^a=rtpmap:${first} red/`, 'im').test(this.answer) })
    const sdp = this.answer.replace(/^a=ptime:.*\r\n/gm, '') + `a=ptime:${this.protection.packetMs}\r\n`
    return this.peer.setRemoteDescription({ type: 'answer', sdp })
  }

  async chooseMode(mode) {
    const before = this.protection.bufferMs
    this.protection.choose(mode)
    // Browsers take minutes to give up sound they already keep aside: starting over takes a moment.
    if (this.peer && this.protection.bufferMs < before) return this.reopen()
    if (this.peer?.signalingState === 'stable' && this.answer) {
      await describeLocally(this.peer, await this.peer.createOffer())
      await this.#acceptAnswer()
      this.copier?.postMessage({ holdMs: this.protection.fill() })
    }
    await this.#applyProtection()
  }

  /** The phone reports twice a second what it received and what it had to make up. */
  async report({ lossPercent = 0, gapMs = 0, asideMs = 0, obeys = true, paused = false }) {
    const again = await this.#sentAgain()
    const lost = Math.max(lossPercent, again.percent)
    const now = performance.now()
    const ms = now - (this.reportedAt ?? now)
    const { bitrate, bufferMs } = this.protection
    const heardMs = paused ? 0 : this.protection.update({ ms, lost, gapMs, asideMs })
    this.reportedAt = now
    if (bitrate !== this.protection.bitrate || bufferMs !== this.protection.bufferMs) this.#applyProtection()
    const holdMs = paused ? 0 : this.protection.hold({ ms, asideMs, obeys })
    if (holdMs) this.copier?.postMessage({ holdMs })
    if (!paused && this.protection.isLate({ now, asideMs })) return this.reopen()
    const recovered = (this.stats.recovered ?? 0) + again.packets
    // A gap stays on screen for a few seconds, or nobody would have time to read it.
    this.gaps = [...(this.gaps ?? []), heardMs].slice(-10)
    const recentGapMs = this.gaps.reduce((sum, gap) => sum + gap, 0)
    if (recovered !== this.stats.recovered) this.send({ type: 'recovered', to: this.id, count: recovered })
    this.stats = { recovered, recentGapMs, paused }
    this.onChange()
  }

  /** The phone only knows about the packets that never came back. Those it asked for again are counted here. */
  async #sentAgain() {
    const stats = await this.sender?.getStats()
    const all = [...(stats?.values() ?? [])]
    const path = all.find(({ type, nominated }) => type === 'candidate-pair' && nominated)
    if (path && path.responsesReceived !== this.answers) this.protection.measure(path.currentRoundTripTime * 1_000)
    this.answers = path?.responsesReceived
    const now = all.find(({ type }) => type === 'outbound-rtp')
    if (!now) return { percent: 0, packets: 0 }
    const before = this.sent?.ssrc === now.ssrc ? this.sent : { packetsSent: 0, retransmittedPacketsSent: 0 }
    this.sent = now
    const again = now.retransmittedPacketsSent - before.retransmittedPacketsSent
    const total = now.packetsSent - before.packetsSent
    const share = total ? again / total : 0
    return { percent: 100 * share, packets: Math.round(share * (total - again)) }
  }

  async #applyProtection() {
    const { bitrate, copies, bufferMs } = this.protection
    this.copier?.postMessage({ copies })
    this.send({ type: 'buffer', to: this.id, ms: bufferMs })
    const settings = this.sender?.getParameters()
    if (!settings?.encodings?.length) return
    settings.encodings[0].maxBitrate = bitrate
    settings.encodings[0].networkPriority = 'high'
    await this.sender.setParameters(settings).catch(() => {})
  }

  #dropPeer() {
    clearTimeout(this.repair)
    this.peer?.close()
    this.copier?.terminate()
    this.peer = this.copier = this.answer = this.sent = this.reportedAt = null
  }

  close() {
    this.#dropPeer()
  }
}
