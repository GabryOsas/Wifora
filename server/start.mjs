import { spawn } from 'node:child_process'
import { createWifora } from './wifora.mjs'
import { Session } from './session.mjs'

const italian = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('it')
const say = (it, en) => console.log(`  ${italian ? it : en}`)

const { WIFORA_TLS_CERT: cert, WIFORA_TLS_KEY: key } = process.env
const certificate = cert && key ? { cert, key } : undefined
const scheme = certificate ? 'https' : 'http'
const firstPort = Number(process.env.PORT) || 3975

function openBrowser(port) {
  if (!process.argv.includes('--open')) return
  const url = `${scheme}://localhost:${port}`
  const [command, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] ?? [
    'xdg-open',
    [url],
  ]
  spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref()
}

const alreadyRunning = (port) =>
  fetch(`${scheme}://127.0.0.1:${port}/api/info`, { signal: AbortSignal.timeout(1_000) })
    .then((response) => response.json())
    .then(({ app }) => app === 'wifora')
    .catch(() => false)

for (let port = firstPort; port < firstPort + 10; port++) {
  const wifora = createWifora({ certificate, session: new Session({ log: (line) => console.log(`  ${line}`) }) })
  try {
    await wifora.listen(port)
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    if (await alreadyRunning(port)) {
      say('Wifora era già acceso: apro la pagina.', 'Wifora was already on: opening its page.')
      openBrowser(port)
      process.exit(0)
    }
    continue
  }
  console.log()
  say(`Wifora è acceso: ${scheme}://localhost:${port}`, `Wifora is on: ${scheme}://localhost:${port}`)
  say('Chiudi questa finestra per spegnerlo.', 'Close this window to turn it off.')
  console.log()
  openBrowser(port)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, () => wifora.close().then(() => process.exit(0)))
  break
}
