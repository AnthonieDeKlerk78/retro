import type { CanvasBoard, Placement } from './rooms'

export interface Rect extends Placement { height: number }
export type Point = { x: number; y: number }
export type View = Point & { scale: number }

export function objects(board: CanvasBoard, heights: number[]) {
  const sections = board.sections.map(({ x, y, width }, i) =>
    ({ x, y, width, height: heights[i] || (width >= 900 ? 190 : 324) }))
  const images = board.images.map(({ x, y, width, ratio }) =>
    ({ x, y, width, height: Math.round(width / ratio) }))
  if (board.mode === 'freeform') return { sections: [], images }

  // Sections grow as notes arrive. Push lower rows down, preserving deliberate
  // overlaps and the original anchors so removing notes closes the gap again.
  const anchors = [...sections, ...images].map(item => ({ item, y: item.y })).sort((a, b) => a.y - b.y)
  for (const [i, { item, y }] of anchors.entries()) {
    for (const above of anchors.slice(0, i)) {
      if (above.y + (above.item.width >= 900 ? 190 : 320) > y || above.item.x >= item.x + item.width || item.x >= above.item.x + above.item.width) continue
      item.y = Math.max(item.y, above.item.y + above.item.height + 24)
    }
  }
  return { sections, images }
}

export function bounds(items: Rect[]): Rect {
  const x = Math.min(...items.map(i => i.x))
  const y = Math.min(...items.map(i => i.y))
  return {
    x, y,
    width: Math.max(...items.map(i => i.x + i.width)) - x,
    height: Math.max(...items.map(i => i.y + i.height)) - y,
  }
}

export function fit(area: Rect, width: number, height: number): View {
  const pad = width < 680 ? 16 : 34
  const scale = Math.max(.0001, Math.min(1.15, (width - pad * 2) / area.width, (height - pad * 2) / area.height))
  return {
    x: (width - area.width * scale) / 2 - area.x * scale,
    y: (height - area.height * scale) / 2 - area.y * scale,
    scale,
  }
}

// Fill a phone with the artwork without stretching it. The overhanging
// edges remain part of the board and are reachable by panning.
export function coverView(area: Rect, width: number, height: number): View {
  const scale = Math.max(width / area.width, height / area.height)
  return {
    x: width / 2 - (area.x + area.width / 2) * scale,
    y: height / 2 - (area.y + area.height / 2) * scale,
    scale,
  }
}

export function zoomAt(view: View, scale: number, origin: Point): View {
  const factor = scale / view.scale
  return {
    x: origin.x - (origin.x - view.x) * factor,
    y: origin.y - (origin.y - view.y) * factor,
    scale,
  }
}

export function coordinate(n: number) {
  return Math.max(-1_000_000, Math.min(1_000_000, Math.round(n)))
}

// Try the visible center and spaces beside existing objects, then expand the board.
export function freeSpace(items: Rect[], center: Point, width: number): Placement {
  const options = [{ x: center.x - width / 2, y: center.y - 175 }]
  for (const item of items) {
    options.push({ x: item.x + item.width + 28, y: item.y }, { x: item.x, y: item.y + item.height + 32 })
  }
  const distance = (p: Point) => Math.hypot(p.x + width / 2 - center.x, p.y + 175 - center.y)
  const available = options.filter(p => items.every(i =>
    i.x >= p.x + width + 18 || p.x >= i.x + i.width + 18 ||
    i.y >= p.y + 360 || p.y >= i.y + i.height + 18))
  // Prefer the placement that keeps the group easy to read on a wide display.
  const score = (p: Point) => {
    const group = bounds([...items, { ...p, width, height: 324 }])
    return Math.max(group.width, group.height * 2.1) + distance(p) * .18
  }
  const pos = available.includes(options[0]) ? options[0] :
    available.sort((a, b) => score(a) - score(b))[0] || options[0]
  return { x: coordinate(pos.x), y: coordinate(pos.y), width }
}
