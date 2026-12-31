import test from 'node:test'
import assert from 'node:assert/strict'
import { arrangePins, pinHeight, pinInset } from '../src/pins.ts'
import type { Note } from '../src/rooms.ts'

const note: Note = { boardId: 'board', id: 'a', message: 'Try again!', name: 'Sam', mine: true, section: 1, color: 'pink' }

test('notes stay within their section and reflow around pinned notes at any scale', () => {
  const notes = Array.from({ length: 100 }, (_, i) => ({
    ...note, id: String(i), ...(i % 4 ? {} : { top: .5, left: .5 }),
  }))
  for (const width of [134, 270, 371, 420, 1160]) {
    const { positions, height, cardWidth } = arrangePins(notes, width, 452)
    const points = Array.from(positions.values())
    assert.equal(points.length, notes.length)
    for (const [i, p] of points.entries()) {
      assert.ok(p.x >= -0.001 && p.x + cardWidth + pinInset * 2 <= width + .001)
      assert.ok(p.y >= 0 && p.y + pinHeight + pinInset * 2 <= height)
      assert.ok(points.slice(0, i).every(other => Math.abs(p.x - other.x) >= cardWidth - 10 ||
        Math.abs(p.y - other.y) >= pinHeight - 10))
    }
  }
})

test('manual placement at an edge follows a resize', () => {
  for (const [w, h] of [[900, 450], [320, 350]]) {
    const result = arrangePins([{ ...note, top: 1, left: 1 }], w, h)
    assert.deepEqual(result.positions.get('a'), { x: w - result.cardWidth - pinInset * 2, y: h - pinHeight - pinInset * 2 })
  }
})
