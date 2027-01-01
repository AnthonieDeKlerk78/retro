import { useState, type FormEvent, type ReactNode } from 'react'
import { Ban, Check, ChevronRight, Dices, Palette, Pencil, PencilLine } from 'lucide-react'
import { colors, noteId, type Board, type CanvasBoard, type Change, type Note, type NoteStyle } from './rooms'
import { Modal } from './ui'
import { BadgePicker, NoteBadge, badge, firstBadge } from './NoteBadge'
import { Doodle, DoodlePad } from './Doodle'
import './creative.css'

export const defaultStyle: NoteStyle = { font: 'hand', paper: 'plain', trim: 'tape', sticker: '' }
const fonts = ['hand', 'round', 'mono', 'serif'] as const
const inks = [
  ['Black', '#211f31'], ['Navy', '#07366a'], ['Berry', '#781038'],
  ['Forest', '#034b36'], ['Violet', '#492189'], ['Brown', '#683110'],
] as const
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
  const { font, paper, trim, sticker, ink = 0, doodle } = design
  return <span className="note-paper" data-font={font} data-size={size} data-trim={trim} style={{ color: inks[ink][1] }}>
    <span className="note-sheet" data-paper={paper}>
      {children}
      <span className="note-signature">
        {caption}
        {doodle
          ? <span className="note-sticker hand-drawn" aria-hidden="true"><Doodle value={doodle} /></span>
          : sticker && stickers.some(([icon]) => icon === sticker) &&
            <span className="note-sticker" aria-hidden="true">{sticker}</span>}
      </span>
    </span>
  </span>
}

export function NotePaper({ note, presenting, large }: {
  note: Note; presenting?: boolean; large?: boolean
}) {
  return <Paper design={note.style ?? defaultStyle} size={large ? 'large' : presenting ? 'present' : 'normal'}
    caption={<NoteBadge name={note.name} design={note.style ?? defaultStyle} mine={note.mine && !presenting && !large} />}>
    <span className="message" dir="auto">{note.message}</span>
  </Paper>
}

function Choices({ label, children }: { label: string; children: ReactNode }) {
  return <div className="note-options" role="group" aria-label={label}>
    <span>{label}</span>
    <div>{children}</div>
  </div>
}

export function NoteEditor({ board, current, section: initialSection, point, note, busy, error, save, onClose, phone }: {
  board: Board; current: CanvasBoard; section: number; point?: {x: number; y: number}; note?: Note; busy: boolean; error: string
  save: (change: Change) => void; onClose: () => void; phone: boolean
}) {
  const free = current.mode === 'freeform'
  const [section, setSection] = useState(initialSection)
  const [message, setMessage] = useState(note?.message ?? '')
  // Reuse the most recent paper and signature in this room. Illustrations belong
  // to individual messages, so only restore those when editing the same note.
  const previous = note ?? board.notes.findLast(n => n.mine)
  const [design, setDesign] = useState<NoteStyle>(() => ({
    ...defaultStyle, ...(previous ? badge(previous.name, previous.style) : firstBadge(board)), ink: 0, ...previous?.style,
    sticker: note?.style?.sticker ?? '', doodle: note?.style?.doodle,
  }))
  const [color, setColor] = useState(previous?.color ?? colors[(free ? design.avatar ?? 0 : section) % colors.length])
  const [panel, setPanel] = useState<'style' | 'badge' | 'draw'>('style')
  const [expanded, setExpanded] = useState(!phone)
  const [page, setPage] = useState(() => stickerPage(design.sticker))
  const [id] = useState(() => note?.id ?? noteId())

  function shuffle() {
    const [sticker] = pick(stickers.filter(([icon]) => icon !== design.sticker))
    setPage(stickerPage(sticker))
    setColor(pick(colors.filter(c => c !== color)))
    setDesign({ ...design, font: pick(fonts), paper: pick(papers), trim: pick(trims),
      ink: Math.floor(Math.random() * inks.length), sticker: design.doodle ? '' : sticker })
  }

  function post(e: FormEvent) {
    e.preventDefault()
    if (!message.trim() || busy) return
    const data = { id, message: message.trim(), color, style: design }
    save(note ? { action: 'edit', ...data } : { action: 'add', boardId: current.id, ...data, ...(free ? point : { section }) })
  }

  return <Modal title={note ? 'Edit note' : 'Add a note'} onClose={onClose} className="note-editor">
    <form onSubmit={post}>
      <div className="note-input">
        {!free && <label className="note-options">Section
          <select value={section} disabled={!!note} onChange={e => setSection(Number(e.target.value))}>
            {current.sections.map((s, i) => <option key={i} value={i}>{s.title}</option>)}
          </select>
        </label>}
        <div className={'note-preview ' + color}>
          <Paper design={design} caption={<>
            <button type="button" className="edit-badge" aria-label="Customize my badge" aria-expanded={panel === 'badge'}
              onClick={() => setPanel(panel === 'badge' ? 'style' : 'badge')}>
              <NoteBadge name={board.name} design={design} /><Pencil size={14}/><span>Badge</span>
            </button>
            <small>{message.length} / {limit}</small>
          </>}>
            <textarea className="message" data-focus value={message} aria-label="Your note" dir="auto"
              placeholder="Write your note…" maxLength={limit} required onChange={e => setMessage(e.target.value)} />
          </Paper>
        </div>
      </div>
      <div className="note-decor">
        {panel === 'badge' ? <BadgePicker design={design} change={setDesign} done={() => setPanel('style')} />
          : panel === 'draw' ? <DoodlePad value={design.doodle ?? ''} onDone={() => setPanel('style')}
            onChange={doodle => setDesign({ ...design, doodle, sticker: '' })} />
          : <>
            <Choices label="Color">
              {colors.map(c => <button key={c} type="button" className={'note-color ' + c} aria-label={c} title={c}
                aria-pressed={color === c} onClick={() => setColor(c)}>
                <span>{color === c && <Check size={19} strokeWidth={3} />}</span>
              </button>)}
            </Choices>
            {expanded && <>
              <Choices label="Ink">
                {inks.map(([name, value], i) => <button key={name} type="button" className="ink-choice"
                  aria-label={name + ' ink'} title={name + ' ink'} aria-pressed={design.ink === i}
                  onClick={() => setDesign({ ...design, ink: i })}>
                  <span style={{ backgroundColor: value }}>{design.ink === i ? <Check size={18}/> : 'Aa'}</span>
                </button>)}
              </Choices>
              <Choices label="Sticker">
                <button type="button" title="No sticker" aria-label="No sticker" aria-pressed={!design.sticker && !design.doodle}
                  onClick={() => setDesign({ ...design, sticker: '', doodle: undefined })}><Ban size={17} /></button>
                {stickers.slice(page * pageSize, (page + 1) * pageSize).map(([sticker, label]) =>
                  <button key={sticker} type="button" className="note-emoji" title={label} aria-label={label}
                    aria-pressed={design.sticker === sticker} onClick={() => setDesign({ ...design, sticker, doodle: undefined })}>{sticker}</button>)}
                <button type="button" title="More stickers" aria-label="More stickers"
                  onClick={() => setPage((page + 1) % (stickers.length / pageSize))}><ChevronRight size={19} /></button>
                <button type="button" className="draw-sticker" aria-label="Draw a sticker" title="Draw a sticker"
                  aria-pressed={!!design.doodle} onClick={() => setPanel('draw')}>
                  {design.doodle ? <Doodle value={design.doodle}/> : <PencilLine size={19}/>}
                </button>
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
            </>}
          </>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="note-submit">
        {panel === 'style' && !expanded ? <button className="button secondary" type="button" onClick={() => setExpanded(true)}>
          <Palette size={18}/>Customize
        </button> : panel === 'style' ? <button className="button secondary" type="button" onClick={shuffle} disabled={busy}>
          <Dices size={20} />Shuffle
        </button> : <button className="button secondary" type="button" onClick={() => setPanel('style')}>
          Design
        </button>}
        <button className="button primary" type="submit" disabled={busy || !message.trim()}>
          {busy ? 'Saving…' : note ? 'Save changes' : 'Post note'}
        </button>
      </div>
    </form>
  </Modal>
}
