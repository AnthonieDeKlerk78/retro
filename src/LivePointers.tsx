import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { MousePointer2, MousePointer2Off } from 'lucide-react'
import { usePresence, type Peer, type PointerPosition } from './presence'
import './pointers.css'

interface Props {
  channel: string
  name: string
  surface: PointerPosition['surface']
}

function worldView(frame: HTMLElement) {
  const world = frame.querySelector<HTMLElement>('.world')
  if (!world) return
  const { left, top } = world.getBoundingClientRect()
  return { left, top, scale: new DOMMatrixReadOnly(getComputedStyle(world).transform).a }
}

function measure(frame: HTMLElement) {
  const sections = new Map<number, DOMRect>()
  frame.querySelectorAll<HTMLElement>('[data-section]').forEach(section => {
    const index = Number(section.dataset.section)
    // The map and its detail panel can show the same section at once.
    if (!sections.has(index)) sections.set(index, section.getBoundingClientRect())
  })
  const map = frame.querySelector('[data-pointer-map]')?.getBoundingClientRect()
  return { bounds: frame.getBoundingClientRect(), world: worldView(frame), sections, map }
}

// Within a section, use fractions of that section so a phone and a display
// can point to the same area even when their board layouts differ.
function locate(e: PointerEvent, frame: HTMLElement, surface: Props['surface']): PointerPosition | null {
  const bounds = frame.getBoundingClientRect()
  const { clientX: x, clientY: y } = e
  if (x < bounds.left || y < bounds.top || x > bounds.right || y > bounds.bottom) return null
  const section = (e.target as Element).closest<HTMLElement>('[data-section]')
  if (section) {
    const rect = section.getBoundingClientRect()
    if (x >= rect.left && y >= rect.top && x <= rect.right && y <= rect.bottom) {
      return { surface, section: Number(section.dataset.section), x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height }
    }
  }
  if (surface === 'canvas') {
    const world = worldView(frame)
    return world ? { surface, x: (x - world.left) / world.scale, y: (y - world.top) / world.scale } : null
  }
  const area = frame.querySelector('[data-pointer-map]')?.getBoundingClientRect() ?? bounds
  if (x < area.left || y < area.top || x > area.right || y > area.bottom) return null
  return { surface, x: (x - area.left) / area.width, y: (y - area.top) / area.height }
}

type Layout = ReturnType<typeof measure>

function Pointer({ peer, layout, surface }: { peer: Peer; layout: Layout; surface: Props['surface'] }) {
  const p = peer.position
  const { bounds, world, sections } = layout
  if (!p || (p.section === undefined && p.surface !== surface)) return null
  let x, y
  if (p.section === undefined && surface === 'canvas') {
    if (!world) return null
    x = world.left - bounds.left + p.x * world.scale
    y = world.top - bounds.top + p.y * world.scale
  } else {
    const rect = p.section === undefined ? layout.map ?? bounds : sections.get(p.section)
    if (!rect) return null
    x = rect.left - bounds.left + p.x * rect.width
    y = rect.top - bounds.top + p.y * rect.height
  }
  if (x < 0 || x > bounds.width || y < 0 || y > bounds.height) return null
  const left = x > Math.max(bounds.width / 2, bounds.width - 156)
  const above = y > bounds.height - 52
  return <div className={'live-pointer' + (left ? ' face-left' : '') + (above ? ' face-up' : '')}
    style={{ color: peer.color, transform: 'translate3d(' + x + 'px,' + y + 'px,0)' }}>
    <svg width="23" height="25" viewBox="0 0 23 25" fill="currentColor">
      <path d="M2 2 L21 13 Q22 14 20 14.5 L12.8 15.5 L8 23 Q7 24 6.5 22 Z" stroke="white" strokeWidth="2" strokeLinejoin="round" />
    </svg>
    <span style={{ backgroundColor: peer.color }} dir="auto">{peer.name}</span>
  </div>
}

export function LivePointers({ channel, name, surface }: Props) {
  const { peers, point, connected } = usePresence(channel, name, true)
  const [controls, setControls] = useState<HTMLElement | null>(null)
  const [visible, setVisible] = useState(true)
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const [layout, setLayout] = useState<Layout>()

  useLayoutEffect(() => {
    function findFrame() {
      setFrame(document.querySelector<HTMLElement>('[data-surface]'))
      setControls(document.getElementById('live-peers'))
    }
    findFrame()
    // Presentation and layout changes can replace the frame on the same board.
    const observer = new MutationObserver(findFrame)
    const room = document.querySelector('.room')
    if (room) observer.observe(room, { childList: true })
    return () => observer.disconnect()
  }, [surface])

  useLayoutEffect(() => {
    if (!frame || frame.dataset.surface !== surface) return
    let tap = 0
    let tick = 0
    function move(e: PointerEvent) {
      if (!e.isPrimary) return
      clearTimeout(tap)
      point(locate(e, frame!, surface))
    }
    function leave(e: PointerEvent) {
      if (!e.isPrimary) return
      clearTimeout(tap)
      if (e.pointerType === 'touch') tap = window.setTimeout(() => point(null), 1600)
      else point(null)
    }
    function update() {
      if (tick) return
      tick = requestAnimationFrame(() => {
        tick = 0
        setLayout(measure(frame!))
      })
    }
    const resize = new ResizeObserver(update)
    function watchSizes() {
      resize.disconnect()
      resize.observe(frame!)
      frame!.querySelectorAll('[data-section]').forEach(section => resize.observe(section))
    }
    const changes = new MutationObserver(records => {
      if (records.some(record => record.type === 'childList')) watchSizes()
      update()
    })
    watchSizes()
    setLayout(measure(frame))
    changes.observe(frame, { attributes: true, attributeFilter: ['style', 'class'], childList: true, subtree: true })
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    frame.addEventListener('pointerdown', move, true)
    frame.addEventListener('pointermove', move, true)
    frame.addEventListener('pointerleave', leave)
    frame.addEventListener('pointercancel', leave)
    return () => {
      clearTimeout(tap)
      cancelAnimationFrame(tick)
      changes.disconnect()
      resize.disconnect()
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
      frame.removeEventListener('pointerdown', move, true)
      frame.removeEventListener('pointermove', move, true)
      frame.removeEventListener('pointerleave', leave)
      frame.removeEventListener('pointercancel', leave)
      point(null)
    }
  }, [frame, point, surface])

  const toggle = visible ? 'Hide live pointers' : 'Show live pointers'
  const bounds = layout?.bounds
  return <>
    {controls && createPortal(<>
      {peers.length > 0 && <div className="live-initials">
        {peers.slice(0, 3).map(peer => <span key={peer.id} title={peer.name} aria-label={peer.name}
          style={{ backgroundColor: peer.color }}>{Array.from(peer.name)[0].toUpperCase()}</span>)}
        {peers.length > 3 && <span title={peers.slice(3).map(peer => peer.name).join(', ')}>+{peers.length - 3}</span>}
      </div>}
      <button type="button" className="icon-button" title={connected ? toggle : 'Connecting live pointers…'}
        aria-label={toggle} aria-pressed={visible} onClick={() => setVisible(v => !v)}>
        {visible ? <MousePointer2 size={20} /> : <MousePointer2Off size={20} />}
      </button>
    </>, controls)}
    {visible && layout && bounds && <div className="live-pointers" aria-hidden="true"
      style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height }}>
      {peers.map(peer => <Pointer key={peer.id} peer={peer} layout={layout} surface={surface} />)}
    </div>}
  </>
}
