import { useState, type FormEvent, type ReactNode } from 'react'
import { Ban, Check, ChevronRight, Dices } from 'lucide-react'
import { colors, noteId, type CanvasBoard, type Change, type Note, type NoteStyle } from './rooms'
import { Modal } from './ui'
import './creative.css'

export const defaultStyle: NoteStyle = { font: 'hand', paper: 'plain', trim: 'tape', sticker: '' }
const fonts = ['hand', 'round', 'mono'] as const
const papers = ['plain', 'lines', 'dots', 'grid'] as const
const trims = ['tape', 'pin', 'none'] as const
const stickers = [
  ['⭐', 'Star'], ['💖', 'Heart'], ['🌈', 'Rainbow'], ['🚀', 'Rocket'], ['😎', 'Cool'],
  ['🌻', 'Sunflower'], ['🍄', 'Mushroom'], ['🐸', 'Frog'], ['🐝', 'Bee'], ['🦋', 'Butterfly'],
  ['🔥', 'Fire'], ['⚡', 'Lightning'], ['🎨', 'Art'], ['💡', 'Idea'], ['🏆', 'Trophy'],
] as const
const pageSize = 5
const limit = 240

function stickerPage(sticker: string) {
  return Math.max(0, Math.floor(stickers.findIndex(([emoji]) => emoji === sticker) / pageSize))
}

function pick<T>(items: readonly T[]) {
  return items[Math.floor(Math.random() * items.length)]
}

// Both the writing surface and the posted note use the same paper and decorations.
function Paper({ design, children, caption, size = 'normal' }: {
  design: NoteStyle; children: ReactNode; caption: ReactNode; size?: 'normal' | 'present' | 'large'
}) {
  const { font, paper, trim, sticker } = design
  return <span className="note-paper" data-font={font} data-size={size} data-trim={trim}>
    <span className="note-sheet" data-paper={paper}>
      {children}
      <span className="note-signature">
        {caption}
        {sticker && stickers.some(([icon]) => icon === sticker) &&
          <span className="note-sticker" aria-hidden="true">{sticker}</span>}
      </span>
    </span>
  </span>
}

export function NotePaper({ note, presenting, large }: {
  note: Note; presenting?: boolean; large?: boolean
}) {
  return <Paper design={note.style ?? defaultStyle} size={large ? 'large' : presenting ? 'present' : 'normal'}
    caption={<span className="author" dir="auto">{note.name}{note.mine && !presenting && !large && ' (you)'}</span>}>
    <span className="message" dir="auto">{note.message}</span>
  </Paper>
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return <div className="note-options" role="group" aria-label={label}>
    <span>{label}</span>
    <div>{children}</div>
  </div>
}

export function NoteEditor({ current, section: initialSection, note, busy, error, save, onClose }: {
  current: CanvasBoard; section: number; note?: Note; busy: boolean; error: string
  save: (change: Change) => void; onClose: () => void
}) {
  const [section, setSection] = useState(initialSection)
  const [message, setMessage] = useState(note?.message ?? '')
  const [color, setColor] = useState(note?.color ?? colors[section % colors.length])
  const [design, setDesign] = useState(note?.style ?? defaultStyle)
  const [page, setPage] = useState(() => stickerPage(design.sticker))
  const [id] = useState(() => note?.id ?? noteId())

  function shuffle() {
    const [sticker] = pick(stickers.filter(([icon]) => icon !== design.sticker))
    setPage(stickerPage(sticker))
    setColor(pick(colors.filter(c => c !== color)))
    setDesign({ font: pick(fonts), paper: pick(papers), trim: pick(trims), sticker })
  }

  function post(e: FormEvent) {
    e.preventDefault()
    if (!message.trim() || busy) return
    const data = { id, message: message.trim(), color, style: design }
    save(note ? { action: 'edit', ...data } : { action: 'add', boardId: current.id, ...data, section })
  }

  return <Modal title={note ? 'Edit note' : 'Add a note'} onClose={onClose} className="note-editor">
    <form onSubmit={post}>
      <label className="note-options">Section
        <select value={section} disabled={!!note} onChange={e => setSection(Number(e.target.value))}>
          {current.sections.map((s, i) => <option key={i} value={i}>{s.title}</option>)}
        </select>
      </label>
      <div className={'note-preview ' + color}>
        <Paper design={design} caption={<small>{message.length} / {limit}</small>}>
          <textarea className="message" data-focus value={message} aria-label="Your note" dir="auto"
            placeholder="Write your note…" maxLength={limit} required onChange={e => setMessage(e.target.value)} />
        </Paper>
      </div>
      <Choices label="Color">
        {colors.map(c => <button key={c} type="button" className={'note-color ' + c} aria-label={c} title={c}
          aria-pressed={color === c} onClick={() => setColor(c)}>
          <span>{color === c && <Check size={19} strokeWidth={3} />}</span>
        </button>)}
      </Choices>
      <Choices label="Sticker">
        <button type="button" title="No sticker" aria-label="No sticker" aria-pressed={!design.sticker}
          onClick={() => setDesign({ ...design, sticker: '' })}><Ban size={17} /></button>
        {stickers.slice(page * pageSize, (page + 1) * pageSize).map(([sticker, label]) =>
          <button key={sticker} type="button" className="note-emoji" title={label} aria-label={label}
            aria-pressed={design.sticker === sticker} onClick={() => setDesign({ ...design, sticker })}>{sticker}</button>)}
        <button type="button" title="More stickers" aria-label="More stickers"
          onClick={() => setPage((page + 1) % (stickers.length / pageSize))}><ChevronRight size={19} /></button>
      </Choices>
      <Choices label="Font">
        {fonts.map(font => <button key={font} type="button" data-font={font} aria-pressed={design.font === font}
          onClick={() => setDesign({ ...design, font })}>{font}</button>)}
      </Choices>
      <Choices label="Paper">
        {papers.map(paper => <button key={paper} type="button" aria-label={paper} title={paper}
          aria-pressed={design.paper === paper} onClick={() => setDesign({ ...design, paper })}>
          <span className="paper-sample" data-paper={paper} />
        </button>)}
      </Choices>
      <Choices label="Trim">
        {trims.map(trim => <button key={trim} type="button" data-trim={trim} aria-pressed={design.trim === trim}
          onClick={() => setDesign({ ...design, trim })}>{trim}</button>)}
      </Choices>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="note-submit">
        <button className="button secondary" type="button" onClick={shuffle} disabled={busy}>
          <Dices size={20} />Shuffle
        </button>
        <button className="button primary" type="submit" disabled={busy || !message.trim()}>
          {busy ? 'Saving…' : note ? 'Save changes' : 'Post note'}
        </button>
      </div>
    </form>
  </Modal>
}
