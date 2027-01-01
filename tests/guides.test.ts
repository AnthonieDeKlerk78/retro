import assert from 'node:assert/strict'
import test from 'node:test'
import { appendGuide, freshGuides, guideRect, placeNewGuides } from '../src/guides.ts'

test('free-form starts with no visible guides and honors custom headings', () => {
  assert.equal(freshGuides('blank').visible, false)
  assert.equal(freshGuides('voyage', ['Notes']).labels.length, 5)
  const titles = ['Today', 'Tomorrow']
  assert.deepEqual(freshGuides('blank', titles).labels.map(g => g.title), titles)
  assert.deepEqual(freshGuides('voyage', titles).labels.map(g => g.title), titles)
})

test('adding headings preserves the others and avoids putting two in one spot', () => {
  let guides = freshGuides('voyage')
  while (guides.labels.length < 8) {
    const next = appendGuide(guides)
    assert.deepEqual(next.labels.slice(0, -1), guides.labels)
    const last = guideRect(next.labels.at(-1)!)
    assert.ok(guides.labels.every(label => Math.abs(label.x - last.x - 180) >= 360 ||
      Math.abs(label.y - last.y - 54) >= 108))
    guides = next
  }
  assert.equal(appendGuide(guides).labels.length, 8)
})

test('revealing headings on top of an existing board finds space around its notes', () => {
  const guides = freshGuides('blank')
  const { x, y } = guides.labels[0]
  const note = { x: x - 111, y: y - 93, width: 222, height: 186 }
  const result = placeNewGuides(guides, [note])
  assert.ok(Math.abs(result.labels[0].y - y) >= 147 || Math.abs(result.labels[0].x - x) >= 291)
  assert.deepEqual(result.labels.slice(1), guides.labels.slice(1))
})
