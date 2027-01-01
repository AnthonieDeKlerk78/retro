import assert from 'node:assert/strict'
import test from 'node:test'
import { bounds, coverView, fit, freeSpace, objects, zoomAt } from '../src/geometry.ts'

test('phone cover preserves the center and fills both orientations with no letterboxing', () => {
  for (const [width, height] of [[390, 844], [844, 390], [320, 568], [720, 405]]) {
    for (const area of [{ x: -800, y: -450, width: 1600, height: 900 }, { x: 0, y: 0, width: 750, height: 1000 }]) {
      const { x, y, scale } = coverView(area, width, height)
      assert.ok(x + area.x * scale <= .001 && y + area.y * scale <= .001)
      assert.ok(Math.abs(x + (area.x + area.width / 2) * scale - width / 2) < .001)
      assert.ok(Math.abs(y + (area.y + area.height / 2) * scale - height / 2) < .001)
      assert.equal(scale, Math.max(width / area.width, height / area.height))
    }
  }
})

test('fit includes negative coordinates and the full extent of every object', () => {
  const area = bounds([
    { x: -420, y: 15, width: 240, height: 100 },
    { x: 990, y: -200, width: 360, height: 200 },
  ])
  assert.deepEqual(area, { x: -420, y: -200, width: 1770, height: 315 })
  const { x, y, scale } = fit(area, 1200, 680)
  assert.ok(x + area.x * scale >= 0)
  assert.ok(y + area.y * scale >= 0)
  assert.ok(x + (area.x + area.width) * scale <= 1200)
  assert.ok(y + (area.y + area.height) * scale <= 680)
})

test('zoom keeps the point under the cursor fixed', () => {
  const next = zoomAt({ x: 500, y: -200, scale: 2 }, .5, { x: 200, y: 50 })
  assert.equal(next.x - 150 * next.scale, 200)
  assert.equal(next.y + 125 * next.scale, 50)
})

test('new feedback pushes later rows down without changing the saved layout', () => {
  const board = {
    id: 'a', title: 'Class', images: [], mode: 'canvas' as const, theme: 'meadow' as const, cursorChannel: 'test',
    sections: [0,224,448].map(y => ({ x: 0, y, width: 1360, title: 'Row' })),
  }
  assert.deepEqual(objects(board, [450, 190, 190]).sections.map(s => s.y), [0, 474, 688])
  assert.deepEqual(objects(board, [190, 190, 190]).sections.map(s => s.y), [0, 224, 448])
})

test('new items use empty canvas space near the viewport center', () => {
  const sections = [{ x: 0, y: 0, width: 432, height: 324 }]
  const next = freeSpace(sections, { x: 200, y: 160 }, 420)
  assert.ok(next.x > 432 || next.y > 324)
  assert.deepEqual(freeSpace(sections, { x: -2000, y: 0 }, 420), { x: -2210, y: -175, width: 420 })
})
