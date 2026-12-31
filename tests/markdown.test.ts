import assert from 'node:assert/strict'
import test from 'node:test'
import { boardMarkdown } from '../src/markdown.ts'
import type { Board } from '../src/rooms.ts'

const board: Board = {
  title: 'Science day 🌋', code: 'YZ8ABC', locked: false, host: true, name: 'Host',
  sections: ['Highlights', 'Ideas', 'Questions'], memberCount: 3, revision: 4,
  expiresAt: '2027-01-01T12:00:00Z',
  notes: [
    { id: 'id1', name: 'Sam', section: 2, color: 'blue', mine: false, message: 'Why lava?' },
    { id: 'id2', name: 'Zoë', section: 0, color: 'yellow', mine: false, message: 'Volcanoes!\n\n🔥' },
    { id: 'id3', name: 'Kai', section: 0, color: 'pink', mine: false, message: 'Experiments' },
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
    ...board, title: 'Hello\n# @team', sections: ['[link](https://example.com)'],
    notes: [{ ...board.notes[0], section: 0, name: '<a>www.test.io', message }],
  })
  const [headings, body] = markdown.split('\n\n    # Title')
  assert.doesNotMatch(headings, /\n# |@team|\[link\]|https:|<a>|www\./)
  assert.equal(body, '\n    ```\n    ![image](https://example.com)\n    @team\n    <img src=x>\n')
})
