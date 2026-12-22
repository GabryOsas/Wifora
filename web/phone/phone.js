import { describeLocally, openSignal } from '/shared/link.js'
import { t, translatePage } from '/shared/text.js'
import { readSound } from './stats.js'

const $ = (selector) => document.querySelector(selector)
const audio = $('#audio')

let state = 'join' // join, connecting, waiting, playing, paused, blocked
let message = ''
let signal
let peer
let receiver
let watcher
let screenLock
let code = location.hash.slice(1).toUpperCase()

/** Stays the same while the tab is open, so the PC recognises a phone that comes back. */
const id = (() => {
  const saved = sessionStorage.getItem('wifora.id')
  if (saved) return saved
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0'))
  sessionStorage.setItem('wifora.id', fresh.join(''))
  return fresh.join('')
})()

function deviceName() {
  const agent = navigator.userAgent
  if (/iPhone/.test(agent)) return 'iPhone'
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return 'iPad'
  const model = agent.match(/Android [\d.]+; ([^;)]+)/)?.[1]
  if (/Android/.test(agent)) return model && model !== 'K' ? model : 'Android'
  return /Windows/.test(agent) ? 'PC Windows' : /Macintosh/.test(agent) ? 'Mac' : 'Browser'
}

function join() {
  state = 'connecting'
  message = ''
  render()
  // Phones allow sound only after a tap: this is the tap, even if the sound comes later.
  if (navigator.audioSession) navigator.audioSession.type = 'playback'
  audio.srcObject = new MediaStream()
  audio.play().catch(() => {})

  signal = openSignal({
    hello: () => ({ type: 'join', code, id, name: deviceName(), connected: peer?.connectionState === 'connected' }),
    lost: () => {
      message = t('lost')
      render()
    },
    async receive(incoming) {
      message = ''
      if (incoming.type === 'refused') {
        leave(t({ 'wrong-code': 'wrongCode', 'slow-down': 'slowDown', full: 'full' }[incoming.reason]))
        if (incoming.reason === 'wrong-code') code = ''
      } else if (incoming.type === 'removed') leave(t('removed'))
      else if (incoming.type === 'offer') await answer(incoming.sdp)
      else if (incoming.type === 'buffer') keepAside(incoming.ms)
      else if (incoming.type === 'recovered') recovered = incoming.count
      else if (['joined', 'live'].includes(incoming.type) && !incoming.live) {
        closePeer()
        state = 'waiting'
      } else if (state === 'waiting') state = 'connecting'
      render()
    },
  })
  watcher = setInterval(watch, 500)
}

function leave(reason = '') {
  signal?.send({ type: 'leave' })
  signal?.close()
  signal = null
  clearInterval(watcher)
  closePeer()
  audio.pause()
  audio.srcObject = null
  state = 'join'
  message = reason
  render()
}

function closePeer() {
  peer?.close()
  peer = receiver = null
}

async function answer(sdp) {
  closePeer()
  const current = new RTCPeerConnection()
  peer = current
  sound = readSound.start()
  current.ontrack = ({ receiver: from, streams, track }) => {
    receiver = from
    keepAside()
    audio.srcObject = streams[0] ?? new MediaStream([track])
    if (state !== 'paused') play()
  }
  current.onconnectionstatechange = () => {
    if (current !== peer) return
    if (['disconnected', 'failed'].includes(current.connectionState)) message = t('lost')
    else if (current.connectionState === 'connected') message = ''
    render()
  }
  await current.setRemoteDescription({ type: 'offer', sdp })
  const reply = await describeLocally(current, await current.createAnswer())
  if (current === peer) signal?.send({ type: 'answer', sdp: reply })
}

async function play() {
  try {
    await audio.play()
    state = 'playing'
  } catch (error) {
    // A newer connection replaced this one while it was starting: that one will play.
    if (error.name === 'AbortError') return
    state = 'blocked'
  }
  render()
}

function pause() {
  audio.pause()
  state = 'paused'
  render()
}

// ---- Twice a second: how is the sound doing? The PC decides what to do about it. ----

let sound
let bufferMs = 60
let recovered = 0

/** How much sound to keep aside before playing it: the time to get lost packets back. */
function keepAside(ms = bufferMs) {
  bufferMs = ms
  if (receiver && 'jitterBufferTarget' in receiver) receiver.jitterBufferTarget = ms
}

async function watch() {
  if (peer?.connectionState !== 'connected') return
  const report = sound.next(await peer.getStats())
  signal?.send({
    type: 'stats',
    paused: state !== 'playing',
    obeys: receiver && 'jitterBufferTarget' in receiver,
    ...report,
  })
}

// ---- Page ----

function render() {
  const listening = state === 'playing'
  const joining = state === 'join'
  document.body.classList.toggle('on', listening)
  $('#title').textContent = t(
    {
      join: 'listenTitle',
      connecting: 'connecting',
      waiting: 'waiting',
      playing: 'playing',
      paused: 'paused',
      blocked: 'tapToPlay',
    }[state]
  )
  const repaired = listening && recovered ? t('recovered', { n: recovered }) : ''
  $('#detail').textContent = message || (state === 'waiting' ? t('waitingDetail') : repaired)
  $('#join').hidden = !joining
  $('#codeField').hidden = Boolean(code) && joining && !message
  $('#toggle').hidden = !['playing', 'paused', 'blocked'].includes(state)
  $('#toggleText').textContent = t(listening ? 'pause' : 'play')
  $('#leave').hidden = joining
  keepScreenOn(listening)
}

/** Only works when Wifora runs over HTTPS: elsewhere browsers do not offer it. */
async function keepScreenOn(on) {
  if (!navigator.wakeLock || Boolean(screenLock) === on) return
  if (!on) {
    screenLock.release()
    screenLock = null
    return
  }
  screenLock = await navigator.wakeLock.request('screen').catch(() => null)
  screenLock?.addEventListener('release', () => (screenLock = null))
}

$('#join').onsubmit = (event) => {
  event.preventDefault()
  const typed = $('#code').value.trim().toUpperCase()
  if (!$('#codeField').hidden) code = typed
  if (code) join()
  else $('#code').focus()
}
$('#toggle').onclick = () => (state === 'playing' ? pause() : play())
$('#leave').onclick = () => leave()

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !signal) return
  signal.wake()
  render()
})
addEventListener('hashchange', () => location.reload())

if (navigator.mediaSession) {
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'Wifora', artwork: [{ src: '/shared/icon.png' }] })
  navigator.mediaSession.setActionHandler('play', () => signal && play())
  navigator.mediaSession.setActionHandler('pause', () => signal && pause())
}
if (code) $('#code').value = code
translatePage(render)
