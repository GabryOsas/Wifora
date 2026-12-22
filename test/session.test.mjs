import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newCode, revealAddress } from '../server/session.mjs'
import { connect, connectPc, connectPhone, startWifora } from './helpers.mjs'

test('PC and phone exchange offer and answer', async (t) => {
  const { port } = await startWifora(t)
  const pc = await connectPc(port, true)
  const phone = await connectPhone(port)
  assert.equal((await phone.next('joined')).live, true)
  assert.deepEqual(await pc.next('phone-joined'), {
    type: 'phone-joined',
    id: 'phone-0001',
    name: 'iPhone',
    connected: false,
  })
  pc.send({ type: 'offer', to: 'phone-0001', sdp: 'from the pc' })
  assert.equal((await phone.next('offer')).sdp, 'from the pc')
  phone.send({ type: 'answer', sdp: 'from the phone' })
  assert.deepEqual(await pc.next('answer'), { type: 'answer', from: 'phone-0001', sdp: 'from the phone' })
})

test('the PC tells one phone how much to keep aside, and the others hear nothing', async (t) => {
  const { port } = await startWifora(t)
  const pc = await connectPc(port, true)
  const phone = await connectPhone(port)
  const other = await connectPhone(port, 'phone-0002')
  await pc.next('phone-joined')
  await pc.next('phone-joined')
  pc.send({ type: 'buffer', to: 'phone-0001', ms: 'a lot' })
  pc.send({ type: 'buffer', to: 'phone-0001', ms: 220 })
  pc.send({ type: 'recovered', to: 'phone-0001', count: 7 })
  assert.deepEqual(await phone.next('buffer'), { type: 'buffer', ms: 220 })
  assert.deepEqual(await phone.next('recovered'), { type: 'recovered', count: 7 })
  other.send({ type: 'buffer', to: 'phone-0001', ms: 5 })
  other.send({ type: 'stats', lossPercent: 1 })
  await pc.next('stats')
  for (const { received } of [phone, other]) assert.ok(!received.some(({ type }) => type === 'buffer'))
})

test('a phone may arrive first and is told when the PC starts and stops', async (t) => {
  const { port } = await startWifora(t)
  const phone = await connectPhone(port)
  assert.equal((await phone.next('joined')).live, false)
  const pc = await connectPc(port)
  assert.deepEqual(pc.ready.phones, [{ id: 'phone-0001', name: 'iPhone' }])
  pc.send({ type: 'live', live: true })
  assert.equal((await phone.next('live')).live, true)
  pc.send({ type: 'live', live: false })
  assert.equal((await phone.next('live')).live, false)
})

test('wrong codes are refused, then slowed down', async (t) => {
  const { port } = await startWifora(t)
  for (let i = 0; i < 8; i++) {
    const phone = await connectPhone(port, 'phone-0001', { code: 'WRONG1' })
    assert.equal((await phone.next('refused')).reason, 'wrong-code')
  }
  const phone = await connectPhone(port)
  assert.equal((await phone.next('refused')).reason, 'slow-down')
})

test('the code can be typed in lower case', async (t) => {
  const { port } = await startWifora(t)
  const phone = await connectPhone(port, 'phone-0001', { code: 'abc234' })
  await phone.next('joined')
})

test('a ninth phone is refused, but a known one can always come back', async (t) => {
  const { port } = await startWifora(t)
  for (let i = 0; i < 8; i++) await (await connectPhone(port, `phone-000${i}`)).next('joined')
  assert.equal((await (await connectPhone(port, 'phone-0009')).next('refused')).reason, 'full')
  await (await connectPhone(port, 'phone-0000')).next('joined')
})

test('a phone that drops keeps its place for a moment, one that leaves does not', async (t) => {
  const { port, session } = await startWifora(t)
  const pc = await connectPc(port, true)
  const phone = await connectPhone(port)
  await phone.next('joined')
  phone.socket.terminate()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(session.phones.size, 1)
  const back = await connectPhone(port, 'phone-0001', { connected: true })
  await back.next('joined')
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.equal(session.phones.size, 1, 'the old timer must not remove the phone that came back')
  back.send({ type: 'leave' })
  assert.equal((await pc.next('phone-left')).id, 'phone-0001')
})

test('the PC can disconnect a phone', async (t) => {
  const { port } = await startWifora(t)
  const pc = await connectPc(port, true)
  const phone = await connectPhone(port)
  await phone.next('joined')
  pc.send({ type: 'remove', to: 'phone-0001' })
  await phone.next('removed')
  assert.equal(await phone.closed, 1000)
})

test('phones hear that the PC is gone only after the grace period', async (t) => {
  const { port, session } = await startWifora(t)
  const pc = await connectPc(port, true)
  const phone = await connectPhone(port)
  await phone.next('joined')
  pc.socket.terminate()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(session.live, true)
  assert.equal((await phone.next('live')).live, false)
})

test('opening the PC page twice keeps only the newest', async (t) => {
  const { port } = await startWifora(t)
  const first = await connectPc(port)
  await connectPc(port)
  await first.next('replaced')
})

test('pages of other sites cannot connect', async (t) => {
  const { port } = await startWifora(t)
  await assert.rejects(connect(port, '/signal', 'https://example.com'))
  await assert.rejects(connect(port, '/signal', null))
  await assert.rejects(connect(port, '/unknown'))
})

test('garbage closes the connection without touching the others', async (t) => {
  const { port } = await startWifora(t)
  const pc = await connectPc(port)
  const bad = await connect(port)
  bad.socket.send('not json')
  assert.equal(await bad.closed, 1003)
  pc.send({ type: 'live', live: true })
  assert.equal((await (await connectPhone(port)).next('joined')).live, true)
})

test('hidden addresses get the real one next to them', () => {
  const hidden = 'a=candidate:1 1 udp 2113 1234-abcd.local 5000 typ host generation 0'
  assert.equal(
    revealAddress(`v=0\r\n${hidden}\r\na=end`, '192.168.1.20'),
    `v=0\r\n${hidden}\r\na=candidate:1 1 udp 2113 192.168.1.20 5000 typ host generation 0\r\na=end`
  )
  const plain = 'a=candidate:1 1 udp 2113 192.168.1.9 5000 typ host'
  assert.equal(revealAddress(plain, '192.168.1.20'), plain)
})

test('codes avoid letters that look like numbers', () => {
  for (let i = 0; i < 200; i++) assert.match(newCode(), /^[A-HJ-NP-Z2-9]{6}$/)
})
