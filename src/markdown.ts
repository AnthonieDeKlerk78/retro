import type { Board, Color } from './rooms.ts'

const labels: Record<Color, string> = {
  yellow: '🟨 Yellow', pink: '🩷 Pink', blue: '🟦 Blue',
  green: '🟩 Green', purple: '🟪 Purple', orange: '🟧 Orange',
}

// Keep untrusted titles and names on a single line, outside Markdown syntax.
function label(text: string) {
  return text.replace(/[\r\n]+/g, ' ').replace(/[&<>@#*_~|\x60\[\]\\$:]|\.(?=\w)/g,
    char => `&#${char.charCodeAt(0)};`)
}

function count(n: number) {
  return `${n} ${n === 1 ? 'note' : 'notes'}`
}

export function boardMarkdown(board: Board): string {
  const blocks = ['# ' + label(board.title), count(board.notes.length)]
  for (const page of board.boards) {
    const grouped = board.boards.length > 1
    if (grouped || page.title !== 'Board 1') blocks.push('## ' + label(page.title))
    for (const image of page.images) blocks.push('**Image** · ' + label(image.alt))
    const heading = grouped || page.title !== 'Board 1' ? '### ' : '## '
    const free = page.mode === 'freeform'
    if (free && page.guides?.visible) {
      blocks.push(heading + 'Prompts', page.guides.labels.map(g => '- ' + label(g.title)).join('\n'))
    }
    const groups = free ? [{ title: 'Notes' }] : page.sections
    groups.forEach(({ title }, i) => {
      const notes = board.notes.filter(note => note.boardId === page.id && (free || note.section === i))
      blocks.push(heading + label(title) + ' (' + count(notes.length) + ')')
      for (const note of notes) {
        blocks.push('**' + labels[note.color] + ' · ' + label(note.name) + '**')
        // Use a literal Markdown block even for embedded fences or HTML.
        blocks.push(note.message.split(/\r\n?|\n/).map(line => '    ' + line).join('\n'))
      }
    })
  }
  return blocks.join('\n\n') + '\n'
}

export function downloadBoard(board: Board): void {
  const file = new Blob([boardMarkdown(board)], { type: 'text/markdown;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = `stickies-${new Date().toISOString().slice(0, 10)}.md`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}
