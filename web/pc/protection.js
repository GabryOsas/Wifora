/**
 * Decides how each phone is protected from a bad Wi-Fi, from what that phone reports:
 * - how many copies of older packets travel inside every new one, and how rich the sound can stay to make room for them;
 * - how much sound the phone keeps aside, which is the time left to get back what is missing.
 */

/** From a good Wi-Fi to a terrible one, by share of packets lost. The total sent never grows. */
const LEVELS = [
  { from: 0, bitrate: 192_000, copies: 1, leastMs: 0 },
  { from: 2, bitrate: 128_000, copies: 2, leastMs: 0 },
  { from: 7, bitrate: 96_000, copies: 3, leastMs: 150 },
  { from: 15, bitrate: 64_000, copies: 5, leastMs: 220 },
]
/** When packets are lost because too many are sent, copies make it worse: this is a third of the usual total. */
const CROWDED = { bitrate: 48_000, copies: 1, leastMs: 220 }
const CROWDED_ROUND_TRIP_MS = 150
const CROWDED_PERCENT = 45
const CROWDED_MS = 15_000
const STEPS_MS = [20, 40, 60, 100, 150, 220, 300, 400, 550, 750, 1_000]

export const MODES = {
  // Starts careful and relaxes as soon as the Wi-Fi proves to be good.
  auto: { packetMs: 20, startMs: 100, minMs: 60, maxMs: 550, startLevel: 1, minLevel: 0 },
  // Picture and sound must stay together: short packets and almost nothing kept aside.
  video: { packetMs: 10, startMs: 20, minMs: 20, maxMs: 100, startLevel: 1, minLevel: 0 },
  weak: { packetMs: 20, startMs: 550, minMs: 400, maxMs: 1_000, startLevel: 2, minLevel: 2 },
}

const AUDIBLE_GAP_MS = 8
const CALM_MS = 60_000
const BETTER_MS = 20_000
const PUSH_MS = 40
const LATE_MS = 120
const FURTHEST_MS = 140 // with older copies the browser stops asking for what is still missing

export class Protection {
  constructor(mode = 'auto') {
    this.choose(mode)
  }

  choose(name) {
    this.mode = MODES[name]
    this.level = this.mode.startLevel
    this.bufferMs = this.mode.startMs
    this.loss = this.calmMs = this.betterMs = 0
    this.patienceMs = CALM_MS / 3
    this.restMs = this.expectedGapMs = 0
    this.crowded = this.wasSlow = false
    this.crowdedMs = CROWDED_MS
  }

  /** How long to stop sending when a phone connects or the mode changes, so that it starts with enough aside. */
  fill() {
    this.#expectGap(this.bufferMs)
    return this.bufferMs
  }

  /** Our own stops are reported as gaps too, but they say nothing about the Wi-Fi. */
  #expectGap(ms) {
    this.restMs = ms + 1_000
    this.expectedGapMs = ms * 1.5 + 50
  }

  /** `roundTripMs`: time for a packet to go and for the answer to come back. On a crowded network they queue up. */
  measure(roundTripMs) {
    const slow = roundTripMs > CROWDED_ROUND_TRIP_MS
    if (slow && this.wasSlow) this.#crowd()
    this.wasSlow = slow
  }

  #crowd() {
    if (!this.crowded) this.crowdedMs *= 2 // if it happens again, wait longer before sending more
    this.crowded = true
    this.easyMs = 0
  }

  get plan() {
    return this.crowded ? CROWDED : LEVELS[this.level]
  }

  /**
   * `ms` since the last report, share of packets `lost` on the way, `gapMs` of sound that had to be made up,
   * `asideMs` really kept aside by the phone. Returns the part of the gap that is the fault of the Wi-Fi.
   */
  update({ ms, lost, gapMs, asideMs }) {
    this.#chooseLevel(ms, lost)
    if (this.loss > CROWDED_PERCENT) this.#crowd()
    this.easyMs = this.wasSlow ? 0 : this.easyMs + ms
    if (this.easyMs > this.crowdedMs) this.crowded = false
    this.restMs = Math.max(0, this.restMs - ms)
    const ownGapMs = Math.min(gapMs, this.expectedGapMs)
    this.expectedGapMs = this.restMs ? this.expectedGapMs - ownGapMs : 0
    this.#chooseBuffer(ms, gapMs - ownGapMs, asideMs)
    return gapMs - ownGapMs
  }

  #chooseLevel(ms, lost) {
    // Quick to notice trouble, slow to believe it is over.
    this.loss += (lost - this.loss) * Math.min(1, ms / (lost > this.loss ? 1_000 : 4_000))
    const wanted = Math.max(
      this.mode.minLevel,
      LEVELS.findLastIndex(({ from }) => this.loss >= from)
    )
    this.betterMs = wanted < this.level ? this.betterMs + ms : 0
    if (wanted > this.level) this.level = wanted
    else if (this.betterMs >= BETTER_MS) {
      this.level--
      this.betterMs = 0
    }
  }

  #chooseBuffer(ms, gapMs, asideMs) {
    const { minMs, maxMs } = this.mode
    if (gapMs >= AUDIBLE_GAP_MS) {
      const enough = asideMs + gapMs
      const full = asideMs >= this.bufferMs * 0.75
      if (full || enough > this.bufferMs) {
        this.bufferMs = STEPS_MS.find((step) => step > this.bufferMs && step >= enough) ?? maxMs
      }
      // The last attempt to shorten the wait ended in a gap: be slower to try again.
      this.patienceMs = this.shortened
        ? Math.min(this.patienceMs * 2, 16 * CALM_MS)
        : Math.max(this.patienceMs, CALM_MS)
      this.shortened = false
      this.calmMs = 0
    } else if ((this.calmMs += ms) >= this.patienceMs) {
      this.shortened = this.bufferMs > minMs
      this.bufferMs = STEPS_MS.findLast((step) => step < this.bufferMs) ?? minMs
      this.calmMs = 0
    }
    this.bufferMs = Math.min(maxMs, Math.max(minMs, this.plan.leastMs, this.bufferMs))
  }

  /**
   * How long to stop sending, if the phone has less aside than it should.
   * Browsers fill up very slowly by themselves. After a stop as long as what the phone has, plus a little,
   * everything arrives together and that little stays there: it costs a few hundredths of a second of made up sound.
   */
  hold({ ms, asideMs, obeys }) {
    this.stuckMs = asideMs > this.asideBefore + 4 ? 0 : (this.stuckMs ?? 0) + ms
    this.asideBefore = asideMs
    if (this.restMs || this.crowded || this.bufferMs <= 60) return 0
    if (asideMs < this.bufferMs * 0.75 && (!obeys || this.stuckMs > 2_000)) {
      this.#expectGap(PUSH_MS)
      return asideMs + PUSH_MS
    }
    // Safari cannot be told how much to keep: it keeps as much as the longest wait it remembers, so remind it.
    if (!obeys && asideMs < this.bufferMs * 0.9) {
      this.restMs = 4_000
      return asideMs - PUSH_MS / 2
    }
    return 0
  }

  /** With films and games a wait left over from a bad moment would never go away by itself. */
  isLate({ now, asideMs }) {
    if (this.mode !== MODES.video || asideMs < this.bufferMs + LATE_MS) this.lateSince = null
    else this.lateSince ??= now
    if (!this.lateSince || now - this.lateSince < 5_000 || now < (this.nextRestart ?? 0)) return false
    this.lateSince = null
    this.nextRestart = now + 60_000
    return true
  }

  get bitrate() {
    return this.plan.bitrate
  }
  /** How many packets back each copy goes. Spread out, they survive several losses in a row. */
  get copies() {
    const { copies } = this.plan
    const furthest = Math.max(copies, Math.floor((Math.min(this.bufferMs, FURTHEST_MS) - 20) / this.packetMs))
    if (copies === 1) return [1]
    return Array.from({ length: copies }, (_, i) => Math.round(1 + (i * (furthest - 1)) / (copies - 1)))
  }
  get packetMs() {
    return this.mode.packetMs
  }
}
