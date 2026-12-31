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
  board.sections.forEach((section, i) => {
    const notes = board.notes.filter(note => note.section === i)
    blocks.push(`## ${label(section)} (${count(notes.length)})`)
    for (const note of notes) {
      blocks.push(`**${labels[note.color]} · ${label(note.name)}**`)
      // Four spaces make a literal Markdown block, even for embedded fences or HTML.
      blocks.push(note.message.split(/\r\n?|\n/).map(line => '    ' + line).join('\n'))
    }
  })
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
