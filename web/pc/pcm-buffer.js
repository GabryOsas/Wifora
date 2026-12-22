/**
 * Evens out the sound coming from Windows: it arrives in irregular bursts and leaves at a steady pace.
 * The two run on different clocks, so playback speed is nudged by at most 0.2% to stay in step.
 * It keeps very little aside, and a little more every time that was not enough.
 */
const STEP = 480 // 10 ms at 48 kHz, as much as Windows hands over at a time
const FIRST_TARGET = 2 * STEP
const LAST_TARGET = 6 * STEP
const CAPACITY = 9_600 // 200 ms
const FADE = 96 // 2 ms, enough to avoid a click
const MAX_NUDGE = 0.002

export class PcmBuffer {
  samples = new Float32Array(CAPACITY * 2)
  written = 0
  position = 0
  playing = false
  gain = 0
  target = FIRST_TARGET
  level = FIRST_TARGET

  get waiting() {
    return this.written - this.position
  }

  /** `chunk` holds left and right samples one after the other. */
  push(chunk) {
    for (let i = 0; i + 1 < chunk.length; i += 2) {
      const slot = (this.written++ % CAPACITY) * 2
      this.samples[slot] = chunk[i]
      this.samples[slot + 1] = chunk[i + 1]
    }
    // Live sound: after a stall, skip ahead rather than stay late.
    if (this.waiting > CAPACITY - 512) {
      this.position = this.written - this.target
      this.gain = 0
    }
  }

  read(left, right) {
    if (!this.playing && this.waiting >= this.target) {
      this.playing = true
      this.level = this.waiting
      this.gain = 0
    }
    this.level += (this.waiting - this.level) * 0.02
    const nudge = Math.max(-1, Math.min(1, (this.level - this.target) / this.target)) * MAX_NUDGE
    for (let i = 0; i < left.length; i++) {
      const ending = this.waiting < FADE + 2
      if (this.playing && ending && this.gain <= 0) {
        this.playing = false
        this.target = Math.min(this.target + STEP, LAST_TARGET)
      }
      if (!this.playing || this.waiting < 2) {
        left[i] = right[i] = 0
        continue
      }
      this.gain = Math.max(0, Math.min(1, this.gain + (ending ? -1 : 1) / FADE))
      const whole = Math.floor(this.position)
      const part = this.position - whole
      const a = (whole % CAPACITY) * 2
      const b = ((whole + 1) % CAPACITY) * 2
      left[i] = this.gain * (this.samples[a] + (this.samples[b] - this.samples[a]) * part)
      right[i] = this.gain * (this.samples[a + 1] + (this.samples[b + 1] - this.samples[a + 1]) * part)
      this.position += 1 + nudge
    }
  }
}
