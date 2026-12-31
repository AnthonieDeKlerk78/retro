import { RealtimeClient } from '@supabase/realtime-js'
import { useCallback, useEffect, useRef, useState } from 'react'

export type PointerPosition = {
  surface: 'canvas' | 'fixed' | 'list'
  x: number
  y: number
  section?: number
}
export type Peer = { id: string; name: string; color: string; position: PointerPosition | null }
type Message = Omit<Peer, 'color'> & { kind: 'hello' | 'here' | 'bye' }
type Transport = { send: (message: Message) => void; close: () => void }
type View = { channel: string; peers: Peer[]; connected: boolean }
const empty: View = { channel: '', peers: [], connected: false }
const colors = ['#bd3369', '#2564c4', '#187854', '#8641bd', '#b4481e', '#007788', '#5151bd', '#9d3945']
const idleMs = 10_000

function positionOf(value: unknown): PointerPosition | null | undefined {
  if (value === null) return null
  if (!value || typeof value !== 'object') return
  const { surface, x, y, section } = value as PointerPosition
  if (surface !== 'canvas' && surface !== 'fixed' && surface !== 'list') return
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  if (surface === 'canvas' && section === undefined) {
    if (Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return
  } else if (x < 0 || x > 1 || y < 0 || y > 1) return
  if (section === undefined) return { surface, x, y }
  if (Number.isInteger(section) && section >= 0 && section < 8) return { surface, x, y, section }
}

// Everyone with the topic can broadcast. Treat every field as untrusted.
export function parsePointer(value: unknown): Message | undefined {
  if (!value || typeof value !== 'object') return
  const { id, kind, name, position } = value as Message
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return
  if (kind !== 'hello' && kind !== 'here' && kind !== 'bye') return
  if (typeof name !== 'string' || name.length > 60) return
  const safeName = Array.from(name.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '').trim()).slice(0, 30).join('')
  const point = positionOf(position)
  if (safeName && point !== undefined) return { id, kind, name: safeName, position: point }
}

function connect(topic: string, ready: (connected: boolean) => void, receive: (value: unknown) => void): Transport {
  const url = import.meta.env.VITE_SUPABASE_URL
  if (url) {
    const endpoint = url.replace(/^https:/, 'wss:').replace(/\/$/, '') + '/realtime/v1'
    const client = new RealtimeClient(endpoint, { params: { apikey: import.meta.env.VITE_SUPABASE_KEY } })
    const room = client.channel('pointers:' + topic, { config: { broadcast: { self: false, ack: false } } })
    room.on('broadcast', { event: 'cursor' }, data => receive(data.payload))
      .subscribe(status => ready(status === 'SUBSCRIBED'))
    return {
      send(payload) {
        // A disconnected channel would otherwise fall back to an HTTP request.
        if (client.isConnected() && room.state === 'joined') {
          void room.send({ type: 'broadcast', event: 'cursor', payload })
        }
      },
      close() { void client.removeAllChannels() },
    }
  }

  const socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/presence')
  socket.onopen = () => {
    socket.send(topic)
    ready(true)
  }
  socket.onclose = () => ready(false)
  socket.onmessage = event => {
    try { receive(JSON.parse(event.data)) } catch { /* Ignore malformed frames. */ }
  }
  return {
    send(payload) {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 8192) socket.send(JSON.stringify(payload))
    },
    close() { socket.close() },
  }
}

export function usePresence(channel: string, name: string, enabled: boolean) {
  const [view, setView] = useState(empty)
  const sender = useRef<{ channel: string; point: (p: PointerPosition | null) => void } | null>(null)
  const point = useCallback((p: PointerPosition | null) => {
    if (enabled && sender.current?.channel === channel) sender.current.point(p)
  }, [channel, enabled])

  useEffect(() => {
    if (!enabled || !channel) {
      setView(empty)
      return
    }
    // A fresh, non-privileged identity per tab and board, including on HTTP LANs.
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('')
    const others = new Map<string, { peer: Peer; seen: number }>()
    let transport: Transport | undefined
    let connected = false
    let position: PointerPosition | null = null
    let moved = 0
    let sent = 0
    let frame = 0
    let pending = 0
    let retry = 0
    let delay = 1000

    function refresh() {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setView({ channel, connected, peers: Array.from(others.values(), item => item.peer) })
      })
    }

    function send(kind: Message['kind']) {
      clearTimeout(pending)
      pending = 0
      if (!connected) return
      sent = Date.now()
      transport?.send({ kind, id, name, position: kind === 'bye' ? null : position })
    }

    function schedule(greeting = false) {
      if (!connected || !others.size || pending) return
      // Supabase meters each recipient. Slow down when many classmates move
      // at once, and coalesce announcements during a burst of arrivals.
      let active = 1
      for (const { peer } of others.values()) if (peer.position) active++
      const interval = Math.max(100, Math.min(3000, active * (others.size + 1) * 0.8))
      const wait = Math.max(greeting ? 100 + Math.random() * 500 : 0, sent + interval - Date.now())
      if (!wait) send('here')
      else pending = window.setTimeout(() => send('here'), wait)
    }

    function receive(value: unknown) {
      const message = parsePointer(value)
      if (!message || message.id === id) return
      const { id: key, name, kind, position } = message
      if (kind === 'bye') {
        if (others.delete(key)) refresh()
        return
      }
      if (others.size >= 200 && !others.has(key)) return
      const color = colors[parseInt(key.slice(0, 2), 16) % colors.length]
      const firstPeer = !others.size
      others.set(key, { peer: { id: key, name, color, position }, seen: Date.now() })
      if (kind === 'hello' || (firstPeer && moved >= sent)) schedule(true)
      refresh()
    }

    sender.current = {
      channel,
      point(p) {
        const next = positionOf(p)
        if (next === undefined || (!next && !position)) return
        position = next
        moved = Date.now()
        schedule()
      },
    }

    function stop() {
      clearTimeout(retry)
      send('bye')
      connected = false
      position = null
      const old = transport
      transport = undefined
      old?.close()
      others.clear()
      refresh()
    }
    function start() {
      if (document.hidden || transport) return
      const link = connect(channel, online => {
        if (link !== transport) return
        if (!online) {
          stop()
          retry = window.setTimeout(start, delay)
          delay = Math.min(delay * 2, 15_000)
          return
        }
        delay = 1000
        connected = true
        send('hello')
        refresh()
      }, value => { if (link === transport) receive(value) })
      transport = link
    }
    function visibility() {
      if (document.hidden) stop()
      else start()
    }

    const heartbeat = window.setInterval(() => {
      if (!connected) return
      const now = Date.now()
      for (const [key, item] of others) {
        if (now - item.seen > 30_000) {
          others.delete(key)
          refresh()
        } else if (item.peer.position && now - item.seen > idleMs) {
          item.peer = { ...item.peer, position: null }
          refresh()
        }
      }
      if (position && now - moved > idleMs) {
        position = null
        schedule()
      }
      if (now - sent >= idleMs) send('here')
    }, 1000)

    retry = window.setTimeout(start)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', stop)
    window.addEventListener('pageshow', start)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('pageshow', start)
      clearInterval(heartbeat)
      sender.current = null
      stop()
      cancelAnimationFrame(frame)
    }
  }, [channel, name, enabled])

  const { peers, connected } = enabled && view.channel === channel ? view : empty
  return { peers, point, connected }
}
