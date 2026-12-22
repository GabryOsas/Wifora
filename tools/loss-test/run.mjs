/**
 * npm run test:loss [auto|video|weak] - how much sound survives on a bad Wi-Fi.
 * Takes about a minute and needs Chrome. The numbers in the documentation come from here.
 */
import { EventEmitter } from 'node:events'
import { Capture } from '../../server/capture.mjs'
import { lanAddresses } from '../../server/network.mjs'
import { createWifora } from '../../server/wifora.mjs'
import { Browser, findChrome, LossyLink, sleep } from './harness.mjs'

const LEARNING_MS = 10_000
const LISTEN_MS = 30_000
const MODE = process.argv[2] ?? 'auto'
const NETWORKS = [
  { name: 'perfect' },
  { name: '5% lost', loss: 0.05, seed: 2 },
  { name: '10% lost', loss: 0.1, seed: 3 },
  { name: '20% lost', loss: 0.2, seed: 5 },
  { name: '30% lost', loss: 0.3, seed: 6 },
  { name: 'signal gone for 0.1 s, 15% of the time', loss: 0.15, outage: 100, seed: 7 },
  { name: 'stops up to 0.2 s, once a second', freeze: 150, jitterMs: 6, seed: 9 },
  { name: 'both, and 20% lost', loss: 0.2, outage: 80, freeze: 150, jitterMs: 8, seed: 10 },
]

/** Pretend music: chords, a beat and hiss, different on the left and on the right. */
function music(start, frames) {
  const samples = new Float32Array(frames * 2)
  for (let i = 0; i < frames; i++) {
    const t = (start + i) / 48_000
    const beat = Math.exp(-8 * (t % 0.5))
    const wave = (frequency) => Math.sin(2 * Math.PI * frequency * t)
    const chord = [220, 277.2, 329.6, 440, 659.3].reduce((sum, frequency, n) => sum + wave(frequency) / (n + 2), 0)
    samples[i * 2] = 0.3 * chord + 0.4 * beat * wave(70) + (Math.random() - 0.5) * (0.12 + 0.5 * beat)
    samples[i * 2 + 1] = 0.25 * wave(523.3) + (Math.random() - 0.5) * 0.15
  }
  return samples
}

function playMusic() {
  const helper = new EventEmitter()
  const startedAt = Date.now()
  let made = 0
  helper.stdout = new EventEmitter()
  const timer = setInterval(() => {
    while (made * 10 < Date.now() - startedAt) {
      helper.stdout.emit('data', Buffer.from(music(made++ * 480, 480).buffer))
    }
  }, 5)
  helper.kill = () => clearInterval(timer)
  return helper
}

const readCounters = `(async () => {
  const reports = [...(await window.__peers.at(-1).getStats()).values()]
  const { concealedSamples, silentConcealedSamples, concealmentEvents, totalSamplesReceived, jitterBufferDelay,
    jitterBufferEmittedCount } = reports.find((report) => report.type === 'inbound-rtp')
  return { made: concealedSamples - silentConcealedSamples, gaps: concealmentEvents, all: totalSamplesReceived,
    delay: jitterBufferDelay, emitted: jitterBufferEmittedCount }
})()`

/** One PC and one phone on their own pretend Wi-Fi, already playing. */
async function connect(browser, { name, ...network }, ip) {
  const wifora = createWifora({ capture: new Capture({ start: playMusic, available: true }) })
  const port = await wifora.listen(0)
  const link = await new LossyLink({ ip, ...network }).open()
  const pc = await browser.open(`http://localhost:${port}/`, { side: 'pc', link })
  await pc.waitFor(`document.querySelector('#code').textContent.length === 6`)
  await pc.evaluate(`document.querySelector('input[name="mode"][value="${MODE}"]').click()`)
  await pc.evaluate(`document.querySelector('#power').click()`)
  await pc.waitFor(`document.querySelector('#air').classList.contains('on')`)
  const address = `http://${ip}:${port}/#${wifora.session.code}`
  const phone = await browser.open(address, { side: 'phone', link, mobile: true, width: 390, height: 844 })
  await phone.waitFor(`document.querySelector('#title').textContent`)
  await phone.evaluate(`document.querySelector('#join button').click()`)
  await phone.waitFor(`document.body.classList.contains('on')`, 20_000)
  const start = await phone.waitFor(readCounters, 20_000)
  await sleep(LEARNING_MS)
  const learned = await phone.evaluate(readCounters)
  return { name, phone, start, learned, close: () => (link.close(), wifora.close()) }
}

const missing = (from, to) => `${((100 * (to.made - from.made)) / (to.all - from.all)).toFixed(2)}%`

const [ip] = lanAddresses()
if (!findChrome() || !ip) {
  console.error('This test needs Chrome (or CHROME_PATH) and a network connection.')
  process.exit(1)
}
const browser = await Browser.launch()
const pairs = []
// One after the other, or the start of the last ones would slow down the first.
for (const network of NETWORKS) {
  pairs.push(connect(browser, network, ip))
  await sleep(2_500)
}
const phones = await Promise.all(pairs)
await sleep(LISTEN_MS)
const rows = []
for (const { name, phone, start, learned, close } of phones) {
  const end = await phone.evaluate(readCounters)
  rows.push({
    'pretend Wi-Fi': name,
    'missing, first 10 s': missing(start, learned),
    'missing, after': missing(learned, end),
    gaps: end.gaps - learned.gaps,
    'kept aside (ms)': Math.round((1_000 * (end.delay - learned.delay)) / (end.emitted - learned.emitted)),
  })
  await close()
}
await browser.close()
console.log(`Mode: ${MODE}`)
console.table(rows)
process.exit(0)
