import { MAX_AGE, newSound, writePacket } from './red.js'

const MAX_BYTES = 1_150 // what fits in one packet on any network
const REMEMBERED = 40

/** Sits between the encoder and the network of one phone, and puts the copies in every packet. */
let on = false // some browsers cannot read copies
let copies = [1]
let holdMs = 0
let held = null // while stopping: the packets that wait
let output

function send(frame) {
  // Stops for a moment, then sends everything together: the phone is left with that much sound aside.
  if (holdMs && !held) {
    held = []
    setTimeout(() => {
      for (const waiting of held) output.enqueue(waiting)
      held = null
    }, holdMs)
    holdMs = 0
  }
  if (held) held.push(frame)
  else output.enqueue(frame)
}

onmessage = ({ data }) => {
  if ('on' in data) on = data.on
  if (data.copies) copies = data.copies
  if (data.holdMs) holdMs = data.holdMs
}

onrtctransform = ({ transformer }) => {
  const past = [] // newest first
  const addCopies = new TransformStream({
    start: (controller) => (output = controller),
    transform(frame) {
      if (!on) return send(frame)
      const { type, sound } = newSound(new Uint8Array(frame.data))
      const time = frame.getMetadata().rtpTimestamp
      let room = MAX_BYTES - sound.length
      const chosen = []
      for (const distance of copies) {
        const copy = past[distance - 1]
        const age = copy && (time - copy.time) >>> 0
        if (!copy || age > MAX_AGE || copy.sound.length + 4 > room) continue
        room -= copy.sound.length + 4
        chosen.unshift({ sound: copy.sound, age })
      }
      past.unshift({ time, sound: sound.slice() })
      past.length = Math.min(past.length, REMEMBERED)
      frame.data = writePacket(type, sound, chosen).buffer
      send(frame)
    },
  })
  transformer.readable.pipeThrough(addCopies).pipeTo(transformer.writable)
}
