import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createServer } from 'vite'
import { localRooms } from '../server/localRooms.ts'

test('local room server shares a board between a host and a guest', async t => {
  const server = await createServer({
    configFile: false,
    plugins: [localRooms()],
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'silent',
  })
  t.after(() => server.close())
  await server.listen()
  const address = server.httpServer?.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}/api/board`
  const post = (body: string) => fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
  })
  async function request(action: string, payload: object, status = 200) {
    const response = await post(JSON.stringify({ action, payload }))
    const data = await response.json()
    assert.equal(response.status, status, data.message)
    return data
  }

  assert.equal((await fetch(url)).status, 405)
  assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 415)
  assert.equal((await post('{')).status, 400)
  assert.equal((await post('x'.repeat(921_000))).status, 413)
  const host = await request('create', {
    name: 'Alex', title: 'Science day', sections: ['Highlights', 'Questions'],
  })
  const { code } = host
  assert.match(code, /^[A-Z0-9]{6}$/)
  assert.equal(host.board.host, true)
  const guest = await request('join', { code, name: 'Sam' })
  assert.equal(guest.board.host, false)
  assert.notEqual(guest.token, host.token)
  const note = { boardId: host.board.boards[0].id, id: randomUUID(), section: 0, message: 'The volcano!', color: 'yellow' }
  const added = await request('add', { code, token: guest.token, ...note })
  assert.deepEqual(added.notes, [{ ...note, name: 'Sam', mine: true }])
  const board = await request('read', { code, token: host.token })
  assert.deepEqual(board.notes, [{ ...note, name: 'Sam', mine: false }])
  const denied = await request('read', { code, token: randomUUID() }, 400)
  assert.equal(denied.code, 'P0002')
  assert.deepEqual(Object.keys(denied).sort(), ['code', 'message'])
})
