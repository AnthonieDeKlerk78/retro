import assert from 'node:assert/strict'
import test from 'node:test'
import { boardMarkdown } from '../src/markdown.ts'
import type { Board } from '../src/rooms.ts'

const page = {
  id: 'sample', title: 'Board 1', images: [], mode: 'canvas' as const, theme: 'meadow' as const, cursorChannel: 'test',
  sections: ['Highlights', 'Ideas', 'Questions'].map(title => ({ title, x: 0, y: 0, width: 432 })),
}

const board: Board = {
  title: 'Science day 🌋', code: 'YZ8ABC', locked: false, host: true, name: 'Host',
  boards: [page], focusBoardId: 'sample', focusVersion: 0, memberCount: 3, revision: 4,
  expiresAt: '2027-01-01T12:00:00Z',
  notes: [
    { boardId: 'sample', id: 'id1', name: 'Sam', section: 2, color: 'blue', mine: false, message: 'Why lava?' },
    { boardId: 'sample', id: 'id2', name: 'Zoë', section: 0, color: 'yellow', mine: false, message: 'Volcanoes!\n\n🔥' },
    { boardId: 'sample', id: 'id3', name: 'Kai', section: 0, color: 'pink', mine: false, message: 'Experiments' },
  ],
}

test('export includes every section and preserves the notes in each, without access data', () => {
  const snapshot = { ...board, token: 'private-token' }
  const markdown = boardMarkdown(snapshot)
  assert.match(markdown, /^# Science day 🌋\n\n3 notes/)
  assert.match(markdown, /## Highlights \(2 notes\)\n\n\*\*🟨 Yellow · Zoë\*\*\n\n    Volcanoes!\n    \n    🔥/)
  assert.match(markdown, /Pink · Kai\*\*\n\n    Experiments\n\n## Ideas \(0 notes\)\n\n## Questions \(1 note\)/)
  assert.match(markdown, /Blue · Sam\*\*\n\n    Why lava\?/)
  assert.doesNotMatch(markdown, /YZ8ABC|private-token|Host|id[123]/)
})

test('titles and names cannot inject links, and every message line is literal Markdown code', () => {
  const message = '# Title\r\n```\r![image](https://example.com)\n@team\n<img src=x>'
  const markdown = boardMarkdown({
    ...board, title: 'Hello\n# @team', boards: [{ ...page, sections: [{ ...page.sections[0], title: '[link](https://example.com)' }] }],
    notes: [{ ...board.notes[0], section: 0, name: '<a>www.test.io', message }],
  })
  const [headings, body] = markdown.split('\n\n    # Title')
  assert.doesNotMatch(headings, /\n# |@team|\[link\]|https:|<a>|www\./)
  assert.equal(body, '\n    ```\n    ![image](https://example.com)\n    @team\n    <img src=x>\n')
})

test('multi-board export keeps notes in their own sections and only includes image descriptions', () => {
  const photo = { id: 'secret-image-id', alt: 'Team photo', x: 3, y: 5, width: 280, ratio: 1 }
  const second = { ...page, id: 'second', title: 'Next day', images: [photo] }
  const markdown = boardMarkdown({ ...board, boards: [page, second], notes: [{ ...board.notes[0], boardId: second.id }] })
  assert.match(markdown, /## Board 1.*### Questions \(0 notes\).*## Next day.*Team photo.*### Questions \(1 note\).*Why lava\?/s)
  assert.doesNotMatch(markdown, /secret-image-id/)
})

test('free-form exports keep notes together and list only visible prompts separately', () => {
  const guides = { visible: true, labels: [{ title: 'Big ideas', x: 150, y: 200 }] }
  const snapshot = { ...board, boards: [{ ...page, mode: 'freeform' as const, guides }] }
  const markdown = boardMarkdown(snapshot)
  assert.match(markdown, /## Prompts\n\n- Big ideas\n\n## Notes \(3 notes\).*Why lava.*Volcanoes.*Experiments/s)
  assert.doesNotMatch(markdown, /Highlights|Questions/)
  guides.visible = false
  assert.doesNotMatch(boardMarkdown(snapshot), /Big ideas|Prompts/)
})
