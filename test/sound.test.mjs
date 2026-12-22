import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PcmBuffer } from '../web/pc/pcm-buffer.js'
import { Protection } from '../web/pc/protection.js'
import { MAX_AGE, newSound, writePacket } from '../web/pc/red.js'
import { readSound } from '../web/phone/stats.js'
import { tuneSdp } from '../web/shared/link.js'

const SDP = [
  'm=audio 9 UDP/TLS/RTP/SAVPF 63 111',
  'a=rtpmap:63 red/48000/2',
  'a=fmtp:63 111/111',
  'a=rtpmap:111 opus/48000/2',
  'a=rtcp-fb:111 transport-cc',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  '',
].join('\r\n')

test('the session asks for stereo and for lost packets to be sent again', () => {
  const tuned = tuneSdp(SDP)
  assert.match(tuned, /a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1\r\n/)
  assert.match(tuned, /a=rtcp-fb:111 nack\r\n/)
  assert.match(tuned, /a=rtcp-fb:63 nack\r\n/)
  assert.match(tuned, /a=rtcp-fb:111 rrtr\r\n/)
  assert.doesNotMatch(tuned, /transport-cc/)
  assert.equal(tuneSdp(tuned), tuned, 'tuning twice changes nothing')
  assert.equal(tuneSdp('no opus here'), 'no opus here')
})

/** Plays `seconds` of a sine through the buffer; `skew` is how much faster the source runs. */
function play({ seconds, skew = 0, burst = 480 }) {
  const buffer = new PcmBuffer()
  const left = new Float32Array(128)
  const right = new Float32Array(128)
  const heard = []
  let made = 0
  for (let done = 0; done < seconds * 48_000; done += 128) {
    while (made < done * (1 + skew)) {
      const chunk = new Float32Array(burst * 2)
      for (let i = 0; i < burst; i++) {
        chunk[i * 2] = Math.sin((2 * Math.PI * 200 * made++) / 48_000)
        chunk[i * 2 + 1] = -chunk[i * 2]
      }
      buffer.push(chunk)
    }
    buffer.read(left, right)
    heard.push(...left)
    assert.ok(left.every((sample, i) => Math.abs(sample + right[i]) < 1e-6))
  }
  return heard.slice(9_600)
}
const biggestJump = (samples) => samples.reduce((max, s, i) => (i ? Math.max(max, Math.abs(s - samples[i - 1])) : 0), 0)

test('sound from Windows plays without clicks, even in bursts or on a different clock', () => {
  for (const options of [{}, { burst: 960 }, { skew: 0.0005 }, { skew: -0.0005 }]) {
    const heard = play({ seconds: 20, ...options })
    assert.ok(biggestJump(heard) < 0.03, `click with ${JSON.stringify(options)}`)
    assert.ok(heard.some((sample) => sample > 0.99))
  }
})

test('when the source stops, the sound fades out instead of clicking', () => {
  const buffer = new PcmBuffer()
  buffer.push(new Float32Array(2_400 * 2).fill(0.8))
  const heard = []
  for (let i = 0; i < 40; i++) {
    const left = new Float32Array(128)
    buffer.read(left, new Float32Array(128))
    heard.push(...left)
  }
  assert.ok(biggestJump(heard) < 0.02)
  assert.equal(heard.at(-1), 0)
})

test('after a long stall the sound skips ahead instead of staying late', () => {
  const buffer = new PcmBuffer()
  buffer.push(new Float32Array(48_000 * 2))
  assert.ok(buffer.waiting < 9_600)
})

test('a wait that was too short grows, up to a limit', () => {
  const buffer = new PcmBuffer()
  const first = buffer.target
  for (let round = 0; round < 20; round++) {
    buffer.push(new Float32Array(buffer.target * 2).fill(0.5))
    for (let i = 0; i < 40; i++) buffer.read(new Float32Array(128), new Float32Array(128))
  }
  assert.ok(buffer.target > first)
  assert.ok(buffer.target <= 2_880, 'never more than 60 ms')
})

const bytes = (length, value) => new Uint8Array(length).fill(value)

test('the copies in a packet can be read back, and the browser copy is replaced', () => {
  const written = writePacket(111, bytes(300, 3), [
    { sound: bytes(200, 1), age: 2_880 },
    { sound: bytes(250, 2), age: 960 },
  ])
  const view = new DataView(written.buffer)
  const header = (at) => [written[at] & 0x7f, view.getUint16(at + 1) >> 2, view.getUint16(at + 2) & 0x3ff]
  assert.deepEqual(header(0), [111, 2_880, 200])
  assert.deepEqual(header(4), [111, 960, 250])
  assert.equal(written[8], 111)
  assert.deepEqual(newSound(written), { type: 111, sound: bytes(300, 3) })
  assert.deepEqual(newSound(writePacket(111, bytes(5, 9), [])), { type: 111, sound: bytes(5, 9) })
})

test('a packet leaves out what its format cannot hold', () => {
  const alone = writePacket(111, bytes(10, 1), [])
  assert.deepEqual(writePacket(111, bytes(10, 1), [{ sound: bytes(10, 2), age: MAX_AGE + 1 }]), alone)
  assert.deepEqual(writePacket(111, bytes(10, 1), [{ sound: bytes(1_024, 2), age: 960 }]), alone)
})

const HALF_SECOND = { ms: 500, lost: 0, gapMs: 0, asideMs: 0 }
/** `count` half seconds, all the same. */
function live(protection, count, report) {
  for (let i = 0; i < count; i++) protection.update({ ...HALF_SECOND, asideMs: protection.bufferMs, ...report })
}

test('the worse the Wi-Fi, the more copies travel, without ever sending more in total', () => {
  const protection = new Protection()
  const total = () => protection.bitrate * (1 + protection.copies.length)
  live(protection, 60, {})
  const start = total()
  assert.deepEqual([protection.bitrate, protection.copies], [192_000, [1]])
  let before = protection.copies.length
  for (const lost of [4, 10, 25]) {
    live(protection, 10, { lost })
    assert.ok(protection.copies.length > before, `more copies at ${lost}%`)
    assert.equal(new Set(protection.copies).size, protection.copies.length)
    assert.ok(total() <= start)
    before = protection.copies.length
  }
  live(protection, 200, {})
  assert.deepEqual([protection.bitrate, protection.copies], [192_000, [1]], 'and back once it is over')
})

test('the phone keeps more aside after a gap and less after a calm minute', () => {
  const protection = new Protection()
  assert.equal(protection.bufferMs, 100)
  live(protection, 1, { gapMs: 120 })
  assert.equal(protection.bufferMs, 220, 'enough for a gap that long')
  live(protection, 20, { gapMs: 400 })
  assert.equal(protection.bufferMs, 550, 'never above the limit')
  live(protection, 120, {})
  assert.equal(protection.bufferMs, 400)
})

test('a good Wi-Fi is soon trusted', () => {
  const protection = new Protection()
  live(protection, 60, {})
  assert.deepEqual([protection.bufferMs, protection.bitrate], [60, 192_000])
})

test('if shortening the wait brings a gap back, the next try comes later', () => {
  const protection = new Protection()
  live(protection, 1, { gapMs: 120 })
  live(protection, 120, {})
  assert.equal(protection.bufferMs, 150)
  live(protection, 1, { gapMs: 30 })
  assert.equal(protection.bufferMs, 220)
  live(protection, 120, {})
  assert.equal(protection.bufferMs, 220)
  live(protection, 120, {})
  assert.equal(protection.bufferMs, 150)
})

test('the stops made on purpose are not blamed on the Wi-Fi', () => {
  const protection = new Protection('weak')
  assert.equal(protection.fill(), 550)
  assert.equal(protection.update({ ...HALF_SECOND, gapMs: 560 }), 0)
  assert.equal(protection.bufferMs, 550)
})

test('on a crowded network less is sent, and only a calm spell brings it back', () => {
  const protection = new Protection()
  live(protection, 60, {})
  protection.measure(400)
  assert.equal(protection.bitrate, 192_000, 'one slow answer is not enough')
  protection.measure(400)
  assert.deepEqual([protection.bitrate, protection.copies], [48_000, [1]])
  protection.measure(10)
  live(protection, 40, {})
  assert.equal(protection.bitrate, 48_000)
  live(protection, 40, {})
  assert.equal(protection.bitrate, 192_000)
})

test('each mode keeps its promise', () => {
  const video = new Protection('video')
  live(video, 50, { gapMs: 200 })
  assert.ok(video.bufferMs <= 100, 'films and games never wait long')
  assert.equal(video.packetMs, 10)
  const weak = new Protection('weak')
  live(weak, 2_000, {})
  assert.ok(weak.bufferMs >= 400, 'weak Wi-Fi never waits little')
})

test('a phone that fills up too slowly is helped, and Safari is reminded', () => {
  const protection = new Protection('weak')
  const report = { ms: 500, asideMs: 200, obeys: true }
  assert.equal(protection.hold(report), 0, 'first let the browser try')
  const stops = Array.from({ length: 6 }, () => protection.hold(report))
  assert.ok(stops.includes(240))
  assert.equal(new Protection('weak').hold({ ms: 500, asideMs: 480, obeys: false }), 460)
  const calm = new Protection()
  live(calm, 60, {})
  assert.equal(calm.hold({ ms: 500, asideMs: 10, obeys: false }), 0, 'a good Wi-Fi needs nothing')
})

test('films and games start over when the sound stays late, but not all the time', () => {
  const video = new Protection('video')
  const late = (now, asideMs = 400) => video.isLate({ now, asideMs })
  assert.deepEqual([late(1_000), late(4_000), late(5_000, 30), late(6_000), late(9_000)], Array(5).fill(false))
  assert.equal(late(11_000), true)
  assert.deepEqual([late(12_000), late(40_000)], [false, false])
  assert.equal(late(80_000), true)
  assert.equal(new Protection('weak').isLate({ now: 1e6, asideMs: 5_000 }), false)
})

test('the phone reports what is missing, what was made up and what it keeps aside', () => {
  const sound = readSound.start()
  const report = (values) => new Map([['a', { type: 'inbound-rtp', kind: 'audio', ...values }]])
  sound.next(report({ packetsReceived: 100, packetsLost: 0, concealedSamples: 0, jitterBufferEmittedCount: 0 }))
  const next = report({
    packetsReceived: 145,
    packetsLost: 5,
    concealedSamples: 2_400,
    silentConcealedSamples: 480,
    jitterBufferEmittedCount: 48_000,
    jitterBufferDelay: 2_880,
  })
  assert.deepEqual(sound.next(next), { lossPercent: 10, gapMs: 40, asideMs: 60 })
})
