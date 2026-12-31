import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createServer } from 'vite'
import { WebSocket } from 'ws'
import { localPresence } from '../server/localPresence.ts'
import { parsePointer } from '../src/presence.ts'

const hello = { id: '0a'.repeat(12), name: 'Sam', kind: 'hello', position: null }

test('pointer messages contain only display data with valid board coordinates', () => {
  assert.deepEqual(parsePointer({ ...hello, name: ' S\u202eam ', host: true, token: 'ignored' }), hello)
  for (const position of [
    { surface: 'canvas', x: -1e6, y: 1e6 },
    { surface: 'canvas', section: 0, x: 0.123, y: 0.8 },
    { surface: 'fixed', section: 7, x: 0.25, y: 1 },
    { surface: 'list', x: 0, y: 0.5 },
  ]) {
    const message = { ...hello, kind: 'here', position }
    assert.deepEqual(parsePointer({ ...message, position: { ...position, color: 'ignored' } }), message)
  }
  for (const position of [
    undefined, true, {}, { surface: 'invalid', x: 0, y: 0 },
    { surface: 'canvas', x: NaN, y: 2 }, { surface: 'canvas', x: 1e7, y: 2 },
    { surface: 'canvas', section: 0, x: -1, y: 2 },
    { surface: 'fixed', x: -0.1, y: 0 }, { surface: 'list', x: 0, y: 1.01 },
    { surface: 'fixed', x: 0, y: 0, section: 8 }, { surface: 'list', x: 0, y: 0, section: 0.5 },
  ]) assert.equal(parsePointer({ ...hello, position }), undefined)
  for (const invalid of [{ id: 'bad' }, { name: ' ' }, { name: 'a'.repeat(100) }, { kind: 'remove' }]) {
    assert.equal(parsePointer({ ...hello, ...invalid }), undefined)
  }
})

test('local presence relays within one board without echoes or cross-board traffic', { timeout: 10_000 }, async t => {
  const server = await createServer({
    configFile: false,
    plugins: [localPresence()],
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'silent',
  })
  const clients: WebSocket[] = []
  t.after(async () => {
    clients.forEach(client => client.terminate())
    await server.close()
  })
  await server.listen()
  const address = server.httpServer?.address()
  assert.ok(address && typeof address === 'object')
  const host = '127.0.0.1:' + address.port
  const url = 'ws://' + host + '/api/presence'
  async function connect(board: string) {
    const socket = new WebSocket(url, { origin: 'http://' + host })
    clients.push(socket)
    await once(socket, 'open')
    const messages: string[] = []
    socket.on('message', data => messages.push(data.toString()))
    socket.send(board)
    return { socket, messages }
  }
  const topic = randomUUID()
  const other = await connect(randomUUID())
  const hostTab = await connect(topic)
  const guestTab = await connect(topic)
  const arrived = once(hostTab.socket, 'message')
  const reply = once(guestTab.socket, 'message')
  guestTab.socket.send(JSON.stringify(hello))
  await arrived
  const here = JSON.stringify({ ...hello, id: '0b'.repeat(12), kind: 'here', name: 'Alex' })
  hostTab.socket.send(here)
  await reply
  const invalid = await connect('room-code')
  assert.equal((await once(invalid.socket, 'close'))[0], 1008)
  await assert.rejects(once(new WebSocket(url, { origin: 'https://unrelated.example' }), 'open'))
  assert.deepEqual(hostTab.messages, [JSON.stringify(hello)])
  assert.deepEqual(guestTab.messages, [here])
  assert.deepEqual(other.messages, [])
})
