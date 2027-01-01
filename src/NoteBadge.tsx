import { Check } from 'lucide-react'
import type { Board, NoteStyle } from './rooms'

// IDs are stored on each note. Append new options without reordering the old ones.
const avatars = [
  ['🦊', 'Fox'], ['🐼', 'Panda'], ['🐳', 'Whale'], ['🦉', 'Owl'], ['🐱', 'Cat'], ['🐢', 'Turtle'],
  ['🐶', 'Dog'], ['🦁', 'Lion'], ['🐙', 'Octopus'], ['🐰', 'Rabbit'], ['🐬', 'Dolphin'], ['🐨', 'Koala'],
  ['🦄', 'Unicorn'], ['🐧', 'Penguin'], ['🦖', 'Dinosaur'], ['🐞', 'Ladybug'], ['🐯', 'Tiger'], ['🦥', 'Sloth'],
  ['⛵', 'Sailboat'], ['🌵', 'Cactus'], ['🌙', 'Moon'], ['🪐', 'Planet'], ['💎', 'Diamond'], ['⚽', 'Football'],
] as const
const accents = [
  ['Ocean', '#155090'], ['Berry', '#a31752'], ['Forest', '#11633f'], ['Grape', '#6833a0'],
  ['Rust', '#993719'], ['Teal', '#00616a'], ['Indigo', '#3f3a90'], ['Charcoal', '#31303f'],
] as const

function nameIndex(name: string) {
  return Array.from(name).reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 65536, 0)
}

export function badge(name: string, style?: NoteStyle) {
  const seed = nameIndex(name)
  return {
    avatar: style?.avatar ?? seed % avatars.length,
    accent: style?.accent ?? seed % accents.length,
  }
}

// Prefer an unused combination, even when the same nickname is chosen twice.
// This is a visual cue. Only the room API determines who authored a note.
export function firstBadge(board: Board) {
  const used = new Set(board.notes.map(n => {
    const { avatar, accent } = badge(n.name, n.style)
    return avatar + '/' + accent
  }))
  const seed = nameIndex(board.name) + board.memberCount
  for (let i = 0; i < avatars.length * accents.length; i++) {
    const avatar = (seed + i) % avatars.length
    const accent = (seed + i + Math.floor(i / avatars.length)) % accents.length
    if (!used.has(avatar + '/' + accent)) return { avatar, accent }
  }
  return badge(board.name)
}

export function NoteBadge({ name, design, mine = false }: {
  name: string; design: NoteStyle; mine?: boolean
}) {
  const { avatar, accent } = badge(name, design)
  const [symbol, label] = avatars[avatar]
  return <span className="author" title={name + ' · ' + label} style={{ backgroundColor: accents[accent][1] }}>
    <span className="author-icon" aria-hidden="true">{symbol}</span>
    <span className="author-name"><bdi>{name}</bdi>{mine && ' (you)'}</span>
  </span>
}

export function BadgePicker({ design, change, done }: {
  design: NoteStyle; change: (next: NoteStyle) => void; done: () => void
}) {
  return <div className="badge-picker">
    <div className="design-heading"><strong>My badge</strong>
      <button type="button" className="text-button" onClick={done}><Check size={16}/>Done</button>
    </div>
    <div className="avatar-grid" role="group" aria-label="Badge icon">
      {avatars.map(([symbol, label], i) => <button key={label} type="button" aria-label={label + ' badge'}
        aria-pressed={design.avatar === i} title={label} onClick={() => change({ ...design, avatar: i })}>
        {symbol}
      </button>)}
    </div>
    <div className="accent-grid" role="group" aria-label="Badge color">
      {accents.map(([label, color], i) => <button key={label} type="button" aria-label={label + ' badge color'}
        aria-pressed={design.accent === i} title={label} onClick={() => change({ ...design, accent: i })}>
        <span style={{ backgroundColor: color }}>{design.accent === i && <Check size={18}/>}</span>
      </button>)}
    </div>
    <p>Your name stays on every note. Your next note starts with the look of your last one.</p>
  </div>
}
