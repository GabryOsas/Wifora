import { openSignal } from '/shared/link.js'
import { t, translatePage } from '/shared/text.js'
import { PhoneLink } from './phone-link.js'
import { Sound } from './sound.js'

const $ = (selector) => document.querySelector(selector)
const chosen = (name) => $(`input[name="${name}"]:checked`).value
const choices = (name) => document.querySelectorAll(`input[name="${name}"]`)

const info = await fetch('/api/info').then((response) => response.json())
const links = new Map() // phone id -> PhoneLink
let state = 'off' // off, starting, on
let problem = ''
let network = info.links[0]

const sound = new Sound({
  onEnded: (reason) => stop(t(reason)),
})

// ---- Connection with the phones ----

const signal = openSignal({
  hello: () => ({ type: 'pc', live: state === 'on' }),
  lost: () => {
    if (state === 'off') show(t('serverOff'))
  },
  receive(message) {
    if (message.type === 'ready') {
      if (problem === t('serverOff')) problem = ''
      for (const id of links.keys()) if (!message.phones.some((phone) => phone.id === id)) drop(id)
      for (const phone of message.phones) welcome({ ...phone, connected: true })
    } else if (message.type === 'phone-joined') welcome(message)
    else if (message.type === 'phone-left') drop(message.id)
    else if (message.type === 'answer') links.get(message.from)?.answered(message.sdp)
    else if (message.type === 'stats') links.get(message.from)?.report(message)
    else if (message.type === 'replaced') {
      signal.close()
      stop(t('replaced'))
      $('#power').disabled = true
    }
    render()
  },
})

/** `connected` means the phone still hears us: only its line with the server was renewed. */
function welcome({ id, name, connected }) {
  let link = links.get(id)
  if (!link) {
    link = new PhoneLink({ id, name, mode: chosen('mode'), send: signal.send, onChange: render })
    links.set(id, link)
  } else if (connected && link.state === 'playing') return
  if (state === 'on') link.open(sound.stream.getAudioTracks()[0], sound.stream)
}

function drop(id) {
  links.get(id)?.close()
  links.delete(id)
}

// ---- Start and stop ----

async function start() {
  if (state !== 'off') return
  state = 'starting'
  show('')
  try {
    await sound.start(chosen('source'))
    if (state !== 'starting') return
    state = 'on'
    paintLevel()
    signal.send({ type: 'live', live: true })
    for (const { id, name } of links.values()) welcome({ id, name })
    render()
    $('#stop').focus({ preventScroll: true })
  } catch (error) {
    const known = { NotAllowedError: 'shareRefused', Error: error.message }[error.name]
    const text = t(known ?? '')
    stop(text && text !== error.message ? text : t('failed', { reason: error.message }))
  }
}

function stop(reason = '') {
  const focused = document.activeElement === $('#stop')
  state = 'off'
  sound.stop()
  signal.send({ type: 'live', live: false })
  for (const link of links.values()) link.close()
  heard.fill(0)
  paintLevel()
  show(reason)
  if (focused) $('#power').focus({ preventScroll: true })
}

function show(text) {
  problem = text
  render()
}

// ---- Page ----

const BEAT_MS = 100
const BAR_PX = 7
const heard = new Float32Array(300) // loudness of the last thirty seconds
let heardAt = 0
let quietFor = 0
let zoom = 1

function phoneState(link) {
  if (state !== 'on') return ['phoneWaiting']
  if (link.state !== 'playing') return ['phoneConnecting']
  if (link.stats.paused) return ['phonePaused']
  if (link.stats.recentGapMs > 40) return [chosen('mode') === 'weak' ? 'phoneFar' : 'phoneWeak']
  return link.stats.recovered ? ['phoneRepaired', { n: link.stats.recovered }] : ['phoneGood']
}

function render() {
  const on = state === 'on'
  const playing = [...links.values()].filter((link) => link.state === 'playing').length
  $('#air').classList.toggle('on', on)
  $('#title').textContent = t(on ? 'on' : 'off')
  $('#detail').textContent = !on
    ? t('offDetail')
    : [
        playing === 0 ? t('noPhones') : playing === 1 ? t('onePhone') : t('manyPhones', { n: playing }),
        quietFor > 30 ? t('silent') : '',
      ]
        .filter(Boolean)
        .join('. ')
  $('#powerText').textContent = t(state === 'starting' ? 'starting' : 'start')
  $('#power').disabled = state === 'starting'
  $('#problem').hidden = !problem
  $('#problem').textContent = problem
  for (const input of choices('source')) input.disabled = state !== 'off'
  $('#record').disabled = !on
  $('#record').textContent = t(sound.recording ? 'stopRecord' : 'record')

  $('#phonesEmpty').hidden = links.size > 0
  const list = $('#phones')
  for (const row of [...list.children]) if (!links.has(row.dataset.id)) row.remove()
  for (const link of links.values()) {
    let row = [...list.children].find((item) => item.dataset.id === link.id)
    if (!row) {
      row = document.createElement('li')
      row.dataset.id = link.id
      row.innerHTML = '<strong></strong><span class="state"></span><button class="text-button" type="button"></button>'
      row.querySelector('button').onclick = () => {
        signal.send({ type: 'remove', to: link.id })
        drop(link.id)
        render()
      }
      list.append(row)
    }
    const [key, values] = phoneState(link)
    row.querySelector('strong').textContent = link.name
    row.querySelector('.state').textContent = t(key, values)
    row.querySelector('.state').classList.toggle('bad', ['phoneWeak', 'phoneFar'].includes(key))
    row.querySelector('button').textContent = t('remove')
  }

  $('#hint').textContent = [t(`${chosen('mode')}Hint`), t(`${chosen('style')}Hint`)].filter(Boolean).join(' ')
  $('#pairing').hidden = !network
  $('#noNetwork').hidden = Boolean(network)
  if (network) $('#orType').textContent = t('orType', { address: network.address })
}

function listen() {
  if (state !== 'on') return
  heard.copyWithin(0, 1)
  const loudness = sound.loudness()
  heard[heard.length - 1] = Math.max(0, Math.min(1, (loudness + 40) / 34)) ** 1.6
  heardAt = performance.now()
  const wasQuiet = quietFor > 30
  quietFor = loudness > -66 ? 0 : quietFor + 1
  if (wasQuiet !== quietFor > 30) render()
}

/** The bars are the real loudness, one every tenth of a second: if they move, sound is leaving the PC. */
function paintLevel() {
  const canvas = $('#level')
  const scale = devicePixelRatio
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale)
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale)
  const pen = canvas.getContext('2d')
  pen.setTransform(scale, 0, 0, scale, 0, 0)
  pen.clearRect(0, 0, width, height)
  pen.strokeStyle = '#fff'
  pen.lineWidth = BAR_PX
  pen.lineCap = 'round'
  pen.beginPath()
  // Quiet music fills the strip as much as loud music does.
  const shown = Math.ceil(width / BAR_PX / 2)
  zoom += (0.95 / Math.max(0.2, ...heard.slice(-shown)) - zoom) * 0.03
  const passed = state === 'on' ? Math.min(1, (performance.now() - heardAt) / BEAT_MS) : 1
  for (let i = 1; i <= heard.length; i++) {
    const x = width - BAR_PX / 2 - (i - 2 + passed) * BAR_PX * 2
    if (x < BAR_PX / 2) break
    if (x > width - BAR_PX / 2) continue
    const half = Math.max(0.01, (Math.min(1, heard.at(-i) * zoom) * (height - BAR_PX)) / 2)
    pen.moveTo(x, height / 2 - half)
    pen.lineTo(x, height / 2 + half)
  }
  pen.stroke()
  if (state === 'on') requestAnimationFrame(paintLevel)
}
setInterval(listen, BEAT_MS)
addEventListener('resize', paintLevel)
paintLevel()

$('#power').onclick = start
$('#stop').onclick = () => stop()
$('#volume').oninput = ({ target }) => {
  sound.setVolume(target.value / 100)
  target.style.setProperty('--at', `${target.value}%`)
  $('#volumeText').textContent = `${target.value}%`
}
/** A choice that works while on air, and is still there the next time the page opens. */
function remember(name, apply) {
  const saved = localStorage.getItem(`wifora.${name}`)
  for (const input of choices(name)) {
    if (input.value === saved) input.checked = true
    input.onchange = () => {
      localStorage.setItem(`wifora.${name}`, input.value)
      apply(input.value)
      render()
    }
  }
  apply(chosen(name))
}
remember('mode', (mode) => links.forEach((link) => link.chooseMode(mode)))
remember('style', (style) => sound.setStyle(style))
$('#record').onclick = () => {
  sound.recording ? sound.stopRecording() : sound.record()
  render()
}

function showNetwork() {
  if (network) $('#qr').src = `/api/qr.svg?ip=${network.ip}`
}
$('#network').append(...info.links.map(({ ip }) => new Option(ip, ip)))
$('#networkRow').hidden = info.links.length < 2
$('#network').onchange = ({ target }) => {
  network = info.links.find(({ ip }) => ip === target.value)
  showNetwork()
  render()
}
$('#code').textContent = info.code
if (!info.nativeCapture) {
  $('#windowsChoice').remove()
  $('input[name="source"]').checked = true
}
showNetwork()
translatePage(render)

// Wifora 1 left a cache behind that would keep serving its old pages.
navigator.serviceWorker?.getRegistrations().then((old) => old.forEach((worker) => worker.unregister()))
