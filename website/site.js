/*
 * The picture of what Wifora does with lost packets. Every bar is a packet. A lost one leaves a dot; with recovery on,
 * the copy inside the next packet fills it, or else a second request does, unless that gets lost too.
 */
const canvas = document.querySelector('#packets')
const lossInput = document.querySelector('#loss')
const recovery = document.querySelector('#recovery')
const pause = document.querySelector('#pause')
const BEAT_MS = 110
const BAR = 8

const packets = [] // newest first
let count = 0
let lastBeat = 0
let running = !matchMedia('(prefers-reduced-motion: reduce)').matches
let visible = false

const lost = () => Math.random() < lossInput.value / 100

function send() {
  const beat = count++
  const swing = 0.55 + 0.45 * Math.sin(beat * 0.21) * Math.sin(beat * 0.063 + 1)
  const height = 0.18 + 0.8 * swing * (0.45 + 0.55 * Math.abs(Math.sin(beat * 1.37 + Math.sin(beat * 0.31) * 2)))
  const packet = { height, lost: lost(), shown: 0, repairAt: Infinity }
  if (packet.lost) {
    if (!lost()) packet.repairAt = beat + 2
    else if (!lost()) packet.repairAt = beat + 5
  }
  packets.unshift(packet)
  packets.length = Math.min(packets.length, 400)
}

function draw() {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  canvas.width = Math.round(width * devicePixelRatio)
  canvas.height = Math.round(height * devicePixelRatio)
  const pen = canvas.getContext('2d')
  pen.scale(devicePixelRatio, devicePixelRatio)
  pen.lineWidth = BAR
  pen.lineCap = 'round'
  pen.strokeStyle = '#fff'
  const passed = running ? Math.min(1, (performance.now() - lastBeat) / BEAT_MS) : 1
  let missing = 0
  let seen = 0
  packets.forEach((packet, i) => {
    const x = width - BAR / 2 - (i - 1 + passed) * BAR * 2
    if (x < BAR / 2 || x > width - BAR / 2) return
    const heard = !packet.lost || (recovery.checked && packet.repairAt <= count)
    packet.shown += ((heard ? 1 : 0) - packet.shown) * (running ? 0.22 : 1)
    if (i > 6) {
      seen++
      missing += heard ? 0 : 1
    }
    const half = Math.max(0.01, (packet.height * packet.shown * (height - BAR)) / 2)
    pen.globalAlpha = 0.45 + 0.55 * packet.shown
    pen.beginPath()
    pen.moveTo(x, height / 2 - half)
    pen.lineTo(x, height / 2 + half)
    pen.stroke()
  })
  document.querySelector('#missing').textContent = `${Math.round((100 * missing) / Math.max(1, seen))}%`
}

function frame(now) {
  if (!running || !visible) return
  if (now - lastBeat >= BEAT_MS) {
    send()
    lastBeat = now
  }
  draw()
  requestAnimationFrame(frame)
}

function fresh() {
  packets.length = 0
  for (let i = 0; i < 200; i++) send()
  for (const packet of packets) packet.shown = packet.lost ? 0 : 1
  draw()
}

lossInput.oninput = () => {
  lossInput.style.setProperty('--at', `${(100 * lossInput.value) / lossInput.max}%`)
  document.querySelector('#lossText').textContent = `${lossInput.value}%`
  fresh()
}
recovery.onchange = draw
pause.onclick = () => {
  running = !running
  pause.textContent = running ? pause.dataset.pause : pause.dataset.play
  requestAnimationFrame(frame)
}
pause.textContent = running ? pause.dataset.pause : pause.dataset.play
addEventListener('resize', draw)
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
  requestAnimationFrame(frame)
}).observe(canvas)
lossInput.oninput()
