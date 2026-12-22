import { createSocket } from 'node:dgram'
import { networkInterfaces } from 'node:os'

const VIRTUAL = /cloudflare|warp|vpn|virtual|loopback|tunnel|tap|wintun|tailscale|zerotier|docker|hyper-v|vmware|vbox/i
const HOME_NETWORK = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/

/** Addresses a phone could use to reach this PC, home networks first. */
export function lanAddresses(interfaces = networkInterfaces()) {
  const found = Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([, items]) => items ?? [])
    .filter((item) => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
    .map((item) => item.address)
  return [...found.filter((ip) => HOME_NETWORK.test(ip)), ...found.filter((ip) => !HOME_NETWORK.test(ip))]
}

/** Same list, with the address Windows really uses for the network in first place. */
export async function rankedAddresses() {
  const addresses = lanAddresses()
  if (addresses.length < 2) return addresses
  const main = await new Promise((resolve) => {
    const socket = createSocket('udp4')
    socket.once('error', () => resolve(null))
    // Connecting a UDP socket sends nothing: it only asks Windows which route it would take.
    socket.connect(53, '192.0.2.1', () => {
      resolve(socket.address().address)
      socket.close()
    })
  })
  return addresses.includes(main) ? [main, ...addresses.filter((ip) => ip !== main)] : addresses
}

export const plainIp = (address = '') => address.replace(/^::ffff:/, '')

export const isThisPc = (request) => ['127.0.0.1', '::1'].includes(plainIp(request.socket.remoteAddress))

/**
 * Rejects pages of other sites that try to talk to Wifora through the user's browser:
 * the address must be ours, and a page may only call the address it was loaded from.
 */
export function isTrusted(request) {
  try {
    const { hostname } = new URL(`http://${request.headers.host}`)
    if (!['localhost', '127.0.0.1', '[::1]', ...lanAddresses()].includes(hostname)) return false
    return !request.headers.origin || new URL(request.headers.origin).host === request.headers.host
  } catch {
    return false
  }
}
