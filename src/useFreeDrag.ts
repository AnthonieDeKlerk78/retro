import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { coordinate, type Point } from './geometry'
import type { useCanvasView } from './useCanvasView'

type Drag = {
  pointer: number
  start: Point
  cursor: Point
  result?: Point
  frame?: number
}

function edgeSpeed(offset: number, size: number) {
  // Ease into panning as the finger approaches an edge.
  const pressure = (distance: number) => Math.min(1, Math.max(0, 1 - distance / 42))
  return .72 * (pressure(offset) - pressure(size - offset))
}

// Stickies and floating headings share the same unbounded drag gestures.
export function useFreeDrag(rect: Point, camera: ReturnType<typeof useCanvasView>, movable: boolean,
    move: (point: Point) => Promise<void>, activate: () => void) {
  const drag = useRef<Drag | null>(null)
  const moved = useRef(false)
  const [preview, setPreview] = useState<Point>()
  const pos = preview ?? rect

  useEffect(() => () => {
    if (drag.current?.frame) cancelAnimationFrame(drag.current.frame)
  }, [])

  function start(e: PointerEvent) {
    moved.current = false
    if (!movable || !e.isPrimary || e.button !== 0 || drag.current) return
    const point = { x: e.clientX, y: e.clientY }
    drag.current = { pointer: e.pointerId, start: point, cursor: point }
    // The canvas captures the first pointer on this button. A second
    // touch transfers capture to the canvas and cancels this drag for pinch.
  }

  function update(e: PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    e.stopPropagation()
    d.cursor = { x: e.clientX, y: e.clientY }
    const dx = d.cursor.x - d.start.x, dy = d.cursor.y - d.start.y
    if (!d.result && Math.hypot(dx, dy) < 5) return
    if (!d.result) {
      moved.current = true
      camera.freeze()
      const bounds = camera.frame.current!.getBoundingClientRect()
      let last = performance.now()
      function tick(time: number) {
        if (!d || drag.current !== d) return
        const duration = Math.min(40, Math.max(0, time - last))
        last = time
        const x = duration * edgeSpeed(d.cursor.x - bounds.left, bounds.width)
        const y = duration * edgeSpeed(d.cursor.y - bounds.top, bounds.height)
        if (x || y) {
          camera.panBy(x, y)
          d.start.x += x
          d.start.y += y
          place(d)
        }
        d.frame = requestAnimationFrame(tick)
      }
      d.frame = requestAnimationFrame(tick)
    }
    place(d)
  }

  function place(d: Drag) {
    d.result = {
      x: coordinate(rect.x + (d.cursor.x - d.start.x) / camera.view.scale),
      y: coordinate(rect.y + (d.cursor.y - d.start.y) / camera.view.scale),
    }
    setPreview(d.result)
  }

  async function finish(e: PointerEvent, cancel = false) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    drag.current = null
    if (d.frame) cancelAnimationFrame(d.frame)
    if (d.result && movable && !cancel) await move(d.result)
    setPreview(undefined)
  }

  return {
    pos,
    dragging: !!preview,
    handlers: {
      onPointerDown: start, onPointerMove: update,
      onPointerUp: (e: PointerEvent) => finish(e),
      onLostPointerCapture: (e: PointerEvent) => finish(e, true),
      onPointerCancel: (e: PointerEvent) => finish(e, true),
      onClick(e: MouseEvent) { if (!moved.current || !e.detail) activate() },
      onKeyDown(e: KeyboardEvent) {
        if (!movable || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
        e.preventDefault()
        const step = e.shiftKey ? 64 : 16
        void move({
          x: coordinate(rect.x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0)),
          y: coordinate(rect.y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0)),
        })
      },
    },
  }
}
