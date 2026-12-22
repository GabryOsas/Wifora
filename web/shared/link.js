/** Everything the PC page and the phone page share to talk to each other. */

/** Keeps a connection to the server open, and calls `hello` every time it (re)opens. */
export function openSignal({ hello, receive, lost = () => {} }) {
  let socket
  let timer
  let tries = 0
  let closed = false

  const send = (message) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }
  const connect = () => {
    clearTimeout(timer)
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/signal`)
    socket.onopen = () => {
      tries = 0
      send(hello())
    }
    socket.onmessage = ({ data }) => receive(JSON.parse(data))
    socket.onclose = () => {
      if (closed) return
      lost()
      timer = setTimeout(connect, Math.min(4_000, 300 * 2 ** tries++))
    }
  }
  connect()

  return {
    send,
    /** Phones freeze pages in the background: on return, do not wait for the next try. */
    wake: () => {
      if (!closed && socket.readyState === WebSocket.CLOSED) connect()
    },
    close: () => {
      closed = true
      clearTimeout(timer)
      socket.close(1000)
    },
  }
}

/**
 * Lost packets are repaired in two ways, both asked for in the session description:
 * - "red": every packet also carries a copy of the previous one, so a single loss costs nothing;
 * - "nack": what is still missing is requested again, and on a home network it arrives in time.
 * Stereo must be declared by both sides, or the browser quietly sends mono.
 */
export function tuneSdp(sdp) {
  const lines = sdp.split('\r\n')
  const payload = (name) => sdp.match(new RegExp(`^a=rtpmap:(\\d+) ${name}/48000/2`, 'im'))?.[1]
  const opus = payload('opus')
  if (!opus) return sdp

  const settings = lines.findIndex((line) => line.startsWith(`a=fmtp:${opus} `))
  const wanted = 'stereo=1;sprop-stereo=1'
  if (settings >= 0) {
    if (!lines[settings].includes('stereo=1')) lines[settings] += `;${wanted}`
  } else {
    lines.splice(lines.findIndex((line) => line.startsWith(`a=rtpmap:${opus} `)) + 1, 0, `a=fmtp:${opus} ${wanted}`)
  }
  for (const id of [opus, payload('red')].filter(Boolean)) {
    for (const wish of ['nack', 'rrtr']) {
      const line = `a=rtcp-fb:${id} ${wish}`
      if (!lines.includes(line))
        lines.splice(lines.findIndex((other) => other.startsWith(`a=rtpmap:${id} `)) + 1, 0, line)
    }
  }
  return lines
    .filter((line) => !/^a=rtcp-fb:\d+ transport-cc$|^a=extmap:\d+ \S*transport-wide-cc/.test(line))
    .join('\r\n')
}

/** Sets the tuned description, or the original one in browsers that refuse changes to it. */
export async function describeLocally(peer, description) {
  try {
    await peer.setLocalDescription({ type: description.type, sdp: tuneSdp(description.sdp) })
  } catch {
    await peer.setLocalDescription(description)
  }
  // On a local network all addresses are known at once: waiting for them avoids sending them one by one.
  if (peer.iceGatheringState !== 'complete') {
    await new Promise((resolve) => {
      peer.addEventListener('icegatheringstatechange', () => peer.iceGatheringState === 'complete' && resolve())
      setTimeout(resolve, 1_000)
    })
  }
  return peer.localDescription.sdp
}
