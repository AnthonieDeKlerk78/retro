import type { Note } from './rooms'

export type Pin = { x: number; y: number }
export const pinInset = 15
export const pinHeight = 178
const gap = 17

// Stored coordinates are fractions of the space available to the top-left
// corner. Reflow around placed notes when another screen has fewer columns.
export function arrangePins(notes: Note[], width: number, height: number) {
  const inner = Math.max(1, width - pinInset * 2)
  const columns = Math.max(1, Math.min(notes.length, Math.floor((inner + gap) / (155 + gap))))
  const cardWidth = Math.min(213, (inner + gap) / columns - gap)
  const rangeX = inner - cardWidth
  const stepY = pinHeight + 25
  const rangeY = Math.max(0, height - pinInset * 2 - pinHeight, (Math.ceil(notes.length / columns) - 1) * stepY)
  const positions = new Map<string, Pin>()
  const occupied: Pin[] = []
  let bottom = rangeY
  const fits = (p: Pin) => !occupied.some(q =>
    Math.abs(q.x - p.x) < cardWidth - 10 && Math.abs(q.y - p.y) < pinHeight - 10)
  let nextSlot = 0
  function freeSlot() {
    while (true) {
      const row = Math.floor(nextSlot / columns)
      const col = nextSlot++ % columns
      const x = rangeX / 2 + (col - (columns - 1) / 2) * (cardWidth + gap)
      const p = { x, y: row * stepY + (notes.length === 1 ? rangeY * .14 : 0) }
      if (fits(p)) return p
    }
  }
  const ordered = [...notes].sort((a, b) => Number(b.left !== undefined) - Number(a.left !== undefined))
  for (const note of ordered) {
    const requested = note.left !== undefined && note.top !== undefined
      ? { x: rangeX * note.left, y: rangeY * note.top } : null
    const p = requested && fits(requested) ? requested : freeSlot()
    positions.set(note.id, p)
    occupied.push(p)
    bottom = Math.max(bottom, p.y)
  }
  return { positions, cardWidth, rangeX, rangeY, height: bottom + pinHeight + pinInset * 2 }
}
