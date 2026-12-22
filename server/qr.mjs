import { readFileSync } from 'node:fs'
import QRCode from 'qrcode'

const BLUE = '#1547f0'
const LOGO = readFileSync(new URL('../web/shared/logo.svg', import.meta.url), 'utf8').trim()
const ROOM = { width: 11, height: 7 } // modules left free for the logo
const BAR = 0.88

const round = (value) => Number(value.toFixed(2))

function box(x, y, side, corner) {
  const [line, arc] = [round(side - 2 * corner), round(corner)]
  const turn = (dx, dy) => `a${arc} ${arc} 0 0 1 ${dx * arc} ${dy * arc}`
  return `M${round(x + corner)} ${round(y)}h${line}${turn(1, 1)}v${line}${turn(-1, 1)}h${-line}${turn(-1, -1)}v${-line}${turn(1, -1)}z`
}

/**
 * The QR code drawn like the logo: sound bars everywhere, small screens in the corners.
 * The logo covers about 7% of it, so the code always carries the highest error correction (30%).
 */
export function drawQr(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'H' })
  const { size } = modules
  const screens = [
    { x: 0, y: 0, side: 7 },
    { x: size - 7, y: 0, side: 7 },
    { x: 0, y: size - 7, side: 7 },
  ]
  if (size > 21) screens.push({ x: size - 9, y: size - 9, side: 5 })

  const left = (size - ROOM.width) / 2
  const top = (size - ROOM.height) / 2
  const taken = (x, y) =>
    (x >= left && x < left + ROOM.width && y >= top && y < top + ROOM.height) ||
    screens.some((screen) => x >= screen.x && x < screen.x + screen.side && y >= screen.y && y < screen.y + screen.side)
  const filled = (x, y) => y < size && modules.get(y, x) && !taken(x, y)

  let bars = ''
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (!filled(x, y)) continue
      const start = y
      while (filled(x, y + 1)) y++
      bars += `M${x + 0.5} ${round(start + BAR / 2)}V${round(y + 1 - BAR / 2)}`
    }
  }

  const frames = screens.map(
    ({ x, y, side }) =>
      box(x, y, side, side * 0.07) + box(x + 1, y + 1, side - 2, 0.1) + box(x + 2, y + 2, side - 4, side * 0.09)
  )

  const width = ROOM.width - 2
  const height = (width * 271) / 420
  const place = `x="${round((size - width) / 2)}" y="${round((size - height) / 2)}" width="${width}" height="${round(height)}"`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">` +
    `<path d="${bars}" stroke="${BLUE}" stroke-width="${BAR}" stroke-linecap="round"/>` +
    `<path d="${frames.join('')}" fill="${BLUE}" fill-rule="evenodd"/>` +
    LOGO.replace('<svg', `<svg ${place}`) +
    `</svg>`
  )
}
