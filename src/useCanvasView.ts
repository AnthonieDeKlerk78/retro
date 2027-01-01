import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { coverView, fit, zoomAt, type Point, type Rect, type View } from './geometry'

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

export function useCanvasView(area: Rect, list: boolean, onTap?: (point: Point) => void, cover?: Rect) {
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [manual, setManual] = useState<View>()
  const points = useRef(new Map<number, Point>())
  const tap = useRef<number | null>(null)
  const center = { x: size.width / 2, y: size.height / 2 }
  const fitted = fit(area, size.width, size.height)
  const home = cover && size.width && size.height ? coverView(cover, size.width, size.height) : fitted
  const view = manual ?? home
  const latest = useRef(view)
  const limit = Math.min(.08, fitted.scale)
  const maxScale = Math.max(4, home.scale)
  const clamp = (n: number) => Math.min(maxScale, Math.max(limit, n))

  const landscape = size.width > size.height
  useLayoutEffect(() => {
    if (cover) setManual(undefined)
  }, [landscape, cover?.width, cover?.height])

  useLayoutEffect(() => {
    latest.current = view
  }, [view])
  useLayoutEffect(() => {
    if (!frame.current || list) return
    const el = frame.current
    function measure() { setSize({ width: el.clientWidth, height: el.clientHeight }) }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [list])

  function change(next: View) {
    latest.current = next
    setManual(next)
  }

  useEffect(() => {
    if (!frame.current || list) return
    const el = frame.current
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const v = latest.current
      if (e.ctrlKey || e.metaKey) {
        const scale = Math.min(maxScale, Math.max(limit, v.scale * Math.exp(-e.deltaY * .008)))
        change(zoomAt(v, scale, { x: e.clientX - rect.left, y: e.clientY - rect.top }))
      } else {
        const step = e.deltaMode === 1 ? 16 : 1
        change({ ...v, x: v.x - step * e.deltaX, y: v.y - step * e.deltaY })
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [list, limit, maxScale])

  function point(e: PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const gestures = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || points.current.size >= 2) return
      // Taps still activate a note or photograph. Capture on its button until
      // movement exceeds the tap threshold, then hand the drag to the canvas.
      const button = (e.target as Element).closest('button')
      tap.current = onTap && !button && !points.current.size ? e.pointerId : null
      const el = button ?? e.currentTarget
      el.setPointerCapture(e.pointerId)
      points.current.set(e.pointerId, point(e))
      if (points.current.size === 2) {
        for (const id of points.current.keys()) e.currentTarget.setPointerCapture(id)
      }
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const start = points.current.get(e.pointerId)
      if (!start) return
      const other = Array.from(points.current.values()).find(p => p !== start)
      const end = point(e)
      if (tap.current === e.pointerId && dist(start, end) < 6) return
      tap.current = null
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
        if (dist(start, end) < 6) return
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      points.current.set(e.pointerId, end)
      const v = latest.current
      if (!other) {
        change({ ...v, x: v.x + end.x - start.x, y: v.y + end.y - start.y })
      } else {
        const scale = clamp(v.scale * dist(end, other) / Math.max(1, dist(start, other)))
        const a = mid(start, other), b = mid(end, other)
        const z = zoomAt(v, scale, a)
        change({ ...z, x: z.x + b.x - a.x, y: z.y + b.y - a.y })
      }
    },
    onPointerUp(e: PointerEvent) {
      if (tap.current === e.pointerId && points.current.has(e.pointerId)) onTap?.(point(e))
      tap.current = null
      points.current.delete(e.pointerId)
    },
    onPointerCancel(e: PointerEvent) { points.current.delete(e.pointerId) },
    onLostPointerCapture(e: PointerEvent) {
      if (e.target === e.currentTarget) points.current.delete(e.pointerId)
    },
  }
  function zoom(delta: number) {
    const next = delta === 0 ? 1 : view.scale < .15 && delta < 0 ? view.scale / 2 : Math.round((view.scale + delta) * 100) / 100
    change(zoomAt(view, clamp(next), center))
  }
  // Follow a new note on a zoomed-in phone without moving an auto-fit TV.
  function reveal(rect: Rect, preserveZoom = false) {
    const v = latest.current
    const x = rect.x * v.scale + v.x, y = rect.y * v.scale + v.y
    if ((preserveZoom || v.scale >= .6) && x >= 0 && y >= 0 &&
        x + rect.width * v.scale <= size.width && y + rect.height * v.scale <= size.height) return
    const scale = preserveZoom ? v.scale : Math.min(Math.max(.85, v.scale), (size.width - 24) / rect.width, (size.height - 24) / rect.height)
    if (scale > 0) change({
      x: center.x - (rect.x + rect.width / 2) * scale,
      y: center.y - (rect.y + rect.height / 2) * scale,
      scale,
    })
  }
  return {
    frame, view, gestures, zoom, limit, reveal, auto: !manual, fit: () => setManual(undefined),
    panBy(dx: number, dy: number) {
      const v = latest.current
      change({ ...v, x: v.x + dx, y: v.y + dy })
    },
    freeze: () => change(view),
    center: { x: (center.x - view.x) / view.scale, y: (center.y - view.y) / view.scale },
  }
}
