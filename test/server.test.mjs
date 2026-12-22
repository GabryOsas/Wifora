import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'
import { isThisPc, lanAddresses } from '../server/network.mjs'
import { connect, startWifora } from './helpers.mjs'

const raw = (port, path, headers = {}) =>
  new Promise((resolve, reject) => {
    request({ port, path, headers, host: '127.0.0.1' }, (response) => {
      response.resume()
      resolve(response)
    })
      .on('error', reject)
      .end()
  })

test('serves the PC page here, the phone page on request, and redirects old links', async (t) => {
  const { url } = await startWifora(t)
  assert.match(await (await fetch(url)).text(), /pc\.js/)
  assert.match(await (await fetch(`${url}/phone`)).text(), /phone\.js/)
  const old = await fetch(`${url}/listen.html?room=X`, { redirect: 'manual' })
  assert.deepEqual([old.status, old.headers.get('location')], [302, '/'])
})

test('gives this PC the code and a QR image', async (t) => {
  const { url } = await startWifora(t)
  const info = await (await fetch(`${url}/api/info`)).json()
  assert.equal(info.code, 'ABC234')
  assert.equal(info.nativeCapture, true)
  if (info.links.length) {
    assert.match(info.links[0].url, /^http:\/\/[\d.]+:\d+\/#ABC234$/)
    assert.match(await (await fetch(`${url}/api/qr.svg`)).text(), /<svg/)
  }
})

test('does not serve files outside web/', async (t) => {
  const { port } = await startWifora(t)
  for (const path of ['/../package.json', '/..%2fpackage.json', '/pc/../../package.json', '/%2e%2e/package.json']) {
    assert.ok([403, 404].includes((await raw(port, path)).statusCode), path)
  }
})

test('refuses unknown host names, which other sites could point here', async (t) => {
  const { port } = await startWifora(t)
  assert.equal((await raw(port, '/api/info', { host: `evil.example:${port}` })).statusCode, 403)
  assert.equal((await raw(port, '/api/info', { origin: 'https://evil.example' })).statusCode, 403)
})

test('only local addresses count as this PC', () => {
  const from = (remoteAddress) => isThisPc({ socket: { remoteAddress } })
  assert.ok(from('127.0.0.1') && from('::1') && from('::ffff:127.0.0.1'))
  assert.ok(!from('192.168.1.20') && !from('::ffff:192.168.1.20'))
})

test('home networks come first, virtual adapters never', () => {
  const card = (address) => [{ family: 'IPv4', internal: false, address }]
  assert.deepEqual(
    lanAddresses({
      'VMware Network Adapter': card('192.168.56.1'),
      Mobile: card('100.70.1.2'),
      'Wi-Fi': card('192.168.1.20'),
      Unplugged: card('169.254.3.4'),
    }),
    ['192.168.1.20', '100.70.1.2']
  )
})

test('the sound of the PC arrives whole, whatever the size of the chunks', async (t) => {
  const { port, helpers } = await startWifora(t)
  const page = await connect(port, '/capture')
  const sound = Buffer.from(Float32Array.from({ length: 64 }, (_, i) => i / 64).buffer)
  helpers[0].stdout.emit('data', sound.subarray(0, 13))
  helpers[0].stdout.emit('data', sound.subarray(13, 100))
  helpers[0].stdout.emit('data', sound.subarray(100))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(page.received.every((chunk) => chunk.length % 8 === 0))
  assert.deepEqual(Buffer.concat(page.received), sound)
  page.socket.close()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(helpers[0].killed, 'the helper stops with the page')
})

test('capture restarts when the helper stops', async (t) => {
  const { port, helpers } = await startWifora(t)
  await connect(port, '/capture')
  helpers[0].emit('exit', 1)
  await new Promise((resolve) => setTimeout(resolve, 500))
  assert.equal(helpers.length, 2)
})
