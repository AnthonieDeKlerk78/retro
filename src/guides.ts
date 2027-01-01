import { landmarks } from './voyage.ts'
import type { GuideLabel, Guides, Theme } from './rooms'
import type { Point, Rect } from './geometry'

const prompts = ['What went well?', 'What could be better?', 'New ideas']
// Label centers on the 1600 × 900 illustration, in the same order as landmarks.
const sailing = [[-545, 66], [-510, -126], [0, 138], [540, 30], [495, 388]]
const spots = [
  [-510, -208], [510, -188], [-490, 248], [490, 282],
  [0, -324], [0, 332], [-582, 24], [582, 36],
]

export function freshGuides(theme: Theme, titles?: string[]): Guides {
  // "Notes" is the hidden compatibility section on a previously open board.
  const custom = titles?.length && !(titles.length === 1 && titles[0] === 'Notes')
  const names = custom ? titles : theme === 'voyage' ? landmarks.map(l => l.title) : prompts
  const points = theme === 'voyage' && names.length === sailing.length ? sailing
    : names.length === 1 ? [spots[4]]
    : names.length === 3 ? [spots[0], spots[4], spots[1]]
    : spots
  return { visible: false, labels: names.map((title, i) => ({ title, x: points[i][0], y: points[i][1] })) }
}

// These bounds serve Fit and automatic spacing only. They are never drop targets.
// Keep in sync with the space reserved for headings in place_free_notes.
export function guideRect(label: Point): Rect {
  return { x: label.x - 180, y: label.y - 54, width: 360, height: 108 }
}

function clear(point: Point, items: Rect[]) {
  const rect = guideRect(point)
  return items.every(o => o.x + o.width + 12 <= rect.x || o.x >= rect.x + rect.width + 12 ||
    o.y + o.height + 12 <= rect.y || o.y >= rect.y + rect.height + 12)
}

export function appendGuide(guides: Guides): Guides {
  if (guides.labels.length >= 8) return guides
  const open = spots.find(([x, y]) => clear({ x, y }, guides.labels.map(guideRect)))
  // An unusually placed set of labels can cover more than one initial spot.
  const [x, y] = open ?? [0, 520]
  return { ...guides, labels: [...guides.labels, { title: '', x, y }] }
}

// The first time a host enables headings on a populated board, look for
// nearby open space. After that the host's chosen positions always win.
export function placeNewGuides(guides: Guides, occupied: Rect[]): Guides {
  if (!occupied.length) return guides
  const placed: GuideLabel[] = []
  for (const label of guides.labels) {
    const obstacles = [...occupied, ...placed.map(guideRect)]
    let next = label
    for (let ring = 1; ring <= 16 && !clear(next, obstacles); ring++) {
      const offsets = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]
      const choice = offsets.map(([dx, dy]) => ({
        ...label, x: label.x + dx * ring * 96, y: label.y + dy * ring * 72,
      })).find(p => clear(p, obstacles))
      if (choice) next = choice
    }
    placed.push(next)
  }
  return { ...guides, labels: placed }
}
