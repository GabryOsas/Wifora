/**
 * "red" packets (RFC 2198): one block of new sound, preceded by copies of older ones.
 * The browser writes them with a single copy. Here they are taken apart and written again with as many as needed.
 */
export const MAX_AGE = 16_383 // the format cannot point further back: 341 ms at 48 kHz
const MAX_COPY_BYTES = 1_023

/** The new sound in a packet, without the copies the browser added. */
export function newSound(packet) {
  let at = 0
  let copies = 0
  while (packet[at] & 0x80) {
    copies += ((packet[at + 2] & 3) << 8) | packet[at + 3]
    at += 4
  }
  return { type: packet[at], sound: packet.subarray(at + 1 + copies) }
}

/** `copies` go from the oldest to the newest: `{ sound, age }`, with the age in samples. */
export function writePacket(type, sound, copies) {
  const fitting = copies.filter((copy) => copy.age <= MAX_AGE && copy.sound.length <= MAX_COPY_BYTES)
  const size = fitting.reduce((sum, copy) => sum + 4 + copy.sound.length, 1 + sound.length)
  const packet = new Uint8Array(size)
  let at = 0
  for (const {
    age,
    sound: { length },
  } of fitting) {
    packet.set([0x80 | type, age >> 6, ((age & 63) << 2) | (length >> 8), length & 255], at)
    at += 4
  }
  packet[at++] = type
  for (const block of [...fitting.map((copy) => copy.sound), sound]) {
    packet.set(block, at)
    at += block.length
  }
  return packet
}
