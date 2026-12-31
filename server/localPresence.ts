import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'

// A same-origin, memory-only relay for Vite when no Supabase project is configured.
function install(server: ViteDevServer | PreviewServer) {
  const relay = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const boards = new Map<string, Set<WebSocket>>()

  server.httpServer?.on('upgrade', (request, socket, head) => {
    if (request.url !== '/api/presence') return
    const { origin, host } = request.headers
    if (!host || (origin !== 'http://' + host && origin !== 'https://' + host)) {
      socket.destroy()
      return
    }
    relay.handleUpgrade(request, socket, head, client => {
      // Send the random board topic in the first frame, never in the request URL.
      let topic = ''
      const joinTimeout = setTimeout(() => client.terminate(), 5000)
      let start = Date.now()
      let count = 0
      client.on('message', (data, binary) => {
        if (binary) return client.close(1003)
        if (!topic) {
          const id = data.toString()
          if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) return client.close(1008)
          clearTimeout(joinTimeout)
          topic = id
          if (!boards.has(topic)) boards.set(topic, new Set())
          boards.get(topic)!.add(client)
          return
        }

        if (Date.now() - start >= 1000) {
          start = Date.now()
          count = 0
        }
        if (++count > 20) return
        for (const peer of boards.get(topic) ?? []) {
          if (peer !== client && peer.readyState === WebSocket.OPEN && peer.bufferedAmount < 8192) {
            peer.send(data, { binary: false })
          }
        }
      })
      client.on('error', () => client.terminate())
      client.on('close', () => {
        clearTimeout(joinTimeout)
        const board = boards.get(topic)
        board?.delete(client)
        if (board?.size === 0) boards.delete(topic)
      })
    })
  })

  server.httpServer?.once('close', () => {
    for (const client of relay.clients) client.terminate()
    relay.close()
  })
}

export function localPresence(): Plugin {
  return {
    name: 'local-presence',
    apply: 'serve',
    configureServer: install,
    configurePreviewServer: install,
  }
}
