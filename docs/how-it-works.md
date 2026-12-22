# How it works inside

```
Windows ──► wifora-capture.exe ──► server ──► PC page ═══ WebRTC, straight over the Wi-Fi ═══► phone page
                                     │                                                             │
                                     └────────────── pairing messages (/signal) ───────────────────┘
```

The server never carries the sound to the phones. It hands the sound of Windows to the PC page and introduces the
phones to it. The PC page encodes the sound and sends it to each phone directly.

## Sound from Windows: `capture/` and `server/capture.mjs`

`wifora-capture.exe` reads what the default output device is playing (WASAPI loopback) and writes raw 48 kHz stereo
samples to its output. It follows the default device when it changes, and stops when the server closes its input. The
server starts it when the PC page asks for sound and restarts it if it stops.

The PC page evens out the bursts in `web/pc/pcm-buffer.js`. It keeps 20 ms aside, and 10 more every time that was not
enough, up to 60. Windows and the browser run on slightly different clocks, so it also nudges the speed by at most 0.2%
to stay in step.

If the program is missing, or with "Let me choose", the browser captures the sound through its own share window.

`web/pc/sound.js` then applies the volume and the chosen sound: "Clearer voices" and "Night" are short chains of filters
and compressors.

## Protecting the sound: `web/pc/`

All the decisions are taken on the PC, so the phone needs nothing special. Twice a second each phone reports how much sound
it had to make up, how much it keeps aside and what never arrived. The PC adds how many packets were asked for again.
`protection.js` turns that into three choices, one phone at a time.

**How many copies travel.** The browser can send "red" packets (RFC 2198), which carry the new sound and one copy of the
previous packet. `red-worker.js` sits between the encoder and the network, takes those packets apart and writes them again
with as many copies as needed. Any browser that understands "red" can read them. As copies grow the bitrate goes down, so
the total sent never grows:

| Packets lost | Bitrate  | Copies |
| ------------ | -------- | ------ |
| up to 2%     | 192 kbps | 1      |
| 2 – 7%       | 128 kbps | 2      |
| 7 – 15%      | 96 kbps  | 3      |
| over 15%     | 64 kbps  | 5      |

Copies go up to 140 ms back. Older ones would make the browser stop asking for what is still missing.

**How much the phone keeps aside.** After a gap it grows to what would have been enough, after a calm spell it shrinks. If
shrinking brings a gap back, the next attempt comes later. The browser would take a long time to fill up by itself, so the
PC helps: it stops sending for a moment, then sends everything together, and that much sound stays on the phone. Safari
cannot be told how much to keep, but it remembers the longest wait, so the same stops work there too.

**When to send less.** If the answers of the phone take longer than 150 ms, or almost half of the packets are lost, the
network is full and copies would make it worse. The total goes down to a third until things have been calm for a while.

| Mode            | Packets | Kept aside      | Delay from PC to phone page |
| --------------- | ------- | --------------- | --------------------------- |
| Automatic       | 20 ms   | 60 to 550 ms    | about 0.15 s on good Wi-Fi  |
| Films and games | 10 ms   | 20 to 100 ms    | about 0.1 s                 |
| Weak Wi-Fi      | 20 ms   | 400 to 1,000 ms | about 0.6 s                 |

The delays were measured between two Chrome tabs on one PC: the Wi-Fi and the phone add their own.

## What the session description asks for: `web/shared/link.js`

- `red` is first in the list of codecs, and `nack` lets the phone ask again for what is missing.
- `rrtr` lets the phone measure how long an answer takes. Without it the browser assumes 100 ms and asks again too rarely.
- `transport-cc` is removed: with it Chrome lowers the bitrate by itself as soon as packets are lost.
- `stereo=1` must be written by both sides, or the browser sends mono without saying so.

## Pairing: `server/session.mjs`

One PC, one broadcast, up to eight phones. Messages are JSON over a WebSocket.

| From  | Message                              | Meaning                                                 |
| ----- | ------------------------------------ | ------------------------------------------------------- |
| PC    | `pc { live }`                        | This is the PC page. Answered with `ready { phones }`   |
| PC    | `live { live }`                      | The broadcast started or stopped                        |
| PC    | `offer { to, sdp }`, `remove { to }` | Open the sound to a phone, or disconnect it             |
| PC    | `buffer { to, ms }`                  | How much sound that phone should keep aside             |
| PC    | `recovered { to, count }`            | How many lost packets came back, to show it             |
| Phone | `join { code, id, name, connected }` | Answered with `joined { live }` or `refused { reason }` |
| Phone | `answer { sdp }`, `stats`, `leave`   | Accept the sound, report how it goes, go away           |

A connection that drops keeps its place for five seconds. Browsers hide their address behind a name that many routers
cannot resolve, so the server adds the real one, which it knows, to the session description.

## The QR code: `server/qr.mjs`

It is drawn like the logo and has the logo in the middle, so it uses the highest error correction. The corners must stay
almost square with a solid centre: rounder ones, or bars inside them, stop some readers.

## Who can listen

- Only this PC can open the PC page, read the code or take the sound of Windows.
- Phones need the six-character code, new at every start. After eight wrong tries an address waits up to half a minute.
- Requests from other websites and from unknown host names are refused.
- The sound is always encrypted by WebRTC. Pages and pairing are not, unless you provide a certificate: on a network with
  people you do not trust, use one.
