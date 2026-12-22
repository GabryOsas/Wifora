/** Turns the browser counters into what the PC needs to know about the last half second. */
const RATE = 48 // samples per millisecond

class SoundReader {
  last = null

  next(stats) {
    const now = [...stats.values()].find((report) => report.type === 'inbound-rtp' && report.kind === 'audio')
    const last = this.last ?? now
    this.last = now
    if (!now) return { lossPercent: 0, gapMs: 0, asideMs: 0 }
    const since = (key) => Math.max(0, (now[key] ?? 0) - (last[key] ?? 0))

    const lost = since('packetsLost')
    const total = lost + since('packetsReceived')
    const played = since('jitterBufferEmittedCount')
    return {
      lossPercent: total ? (100 * lost) / total : 0, // never arrived, not even when asked for again
      gapMs: Math.round(Math.max(0, since('concealedSamples') - since('silentConcealedSamples')) / RATE),
      asideMs: played ? Math.round((1_000 * since('jitterBufferDelay')) / played) : 0,
    }
  }
}

export const readSound = { start: () => new SoundReader() }
