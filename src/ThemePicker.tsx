import { useId, useState } from 'react'
import { BringToFront, Check, Move, PanelsTopLeft, Plus, X } from 'lucide-react'
import { BoardPhoto } from './BoardImages'
import { Modal } from './ui'
import { themes, type Access, type BoardMode, type CanvasBoard, type Change, type Guides, type Theme } from './rooms'
import { appendGuide, freshGuides } from './guides'
import { landmarks } from './voyage'
import sailing from '/themes/voyage.webp'
import './voyage-setup.css'

const labels: Record<Theme, string> = {
  meadow: 'Meadow', ocean: 'Ocean', cosmos: 'Cosmos', cork: 'Corkboard', blank: 'Blank', voyage: 'Sailing',
}
const backdrops: Theme[] = ['blank', 'voyage', ...themes]

export function ModePicker({ mode, setMode, onSail }: {
  mode: BoardMode | 'voyage'; setMode: (mode: BoardMode) => void; onSail?: () => void
}) {
  return <fieldset className="layout-picker mode-picker">
    <legend>Board view</legend>
    <button type="button" aria-pressed={mode === 'fixed'} onClick={() => setMode('fixed')}>
      <PanelsTopLeft size={19}/>Fixed sections
    </button>
    <button type="button" aria-pressed={mode === 'canvas'} onClick={() => setMode('canvas')}>
      <BringToFront size={19}/>Movable sections
    </button>
    <button type="button" aria-pressed={mode === 'freeform'} onClick={() => setMode('freeform')}>
      <Move size={19}/>Free-form
    </button>
    {onSail && <button type="button" className="sailing-choice" aria-label="Sailing retro"
      aria-pressed={mode === 'voyage'} onClick={onSail}>
      <img src={sailing} alt="" />
      <span><strong>Sailing retro</strong>Five landmarks on one map</span>
      {mode === 'voyage' && <Check size={20} />}
    </button>}
  </fieldset>
}

export function ThemePicker({ theme, setTheme, freeform }: {
  theme?: Theme | null; setTheme: (t: Theme) => void; freeform?: boolean
}) {
  return <fieldset className={freeform ? 'theme-picker backdrops' : 'theme-picker'}>
    <legend>{freeform ? 'Backdrop' : 'Theme'}</legend>
    {(freeform ? backdrops : themes).map(id => <button type="button" key={id} aria-pressed={id === theme} onClick={() => setTheme(id)}>
      <span className={'scene ' + id}>{id === theme && <Check size={19}/>}</span>
      {labels[id]}
    </button>)}
  </fieldset>
}

export function SectionList({ titles, rename, remove, add, wrap }: {
  titles: string[]; rename: (index: number, title: string) => void; remove: (index: number) => void; add: () => void; wrap?: boolean
}) {
  const Field = wrap ? 'textarea' : 'input'
  return <fieldset className="section-list">
    <legend>Board sections <small>{titles.length} / 8</small></legend>
    {titles.map((title, i) => <div className="section-field" key={i}>
      <span className="section-number">{i + 1}</span>
      <Field value={title} aria-label={'Section ' + (i + 1)} placeholder="Section title" required maxLength={40}
        onChange={e => rename(i, e.target.value.replace(/[\r\n]+/g, ' '))} />
      <button className="icon-button" type="button" aria-label={'Remove section ' + (i + 1)} disabled={titles.length === 1}
        onClick={() => remove(i)}><X size={18} /></button>
    </div>)}
    {titles.length < 8 && <button className="text-button" type="button" onClick={add}><Plus size={19} /> Add section</button>}
  </fieldset>
}

// Follow the selected backdrop until the host edits a heading or moves a saved prompt.
export function useGuideDraft(theme: Theme, titles?: string[], current?: CanvasBoard) {
  const [visible, setVisible] = useState(current?.guides?.visible ?? false)
  const [edits, setEdits] = useState<Guides['labels']>()
  const initial = current?.guides?.labels ?? freshGuides(theme, titles ?? current?.sections.map(s => s.title)).labels
  const defaults = freshGuides('blank').labels
  const switchToSailing = theme === 'voyage' && !titles && initial.length === defaults.length &&
    initial.every(({ title, x, y }, i) => title === defaults[i].title && x === defaults[i].x && y === defaults[i].y)
  const labels = edits ?? (switchToSailing ? freshGuides('voyage').labels : initial)
  const trimmed = labels.map(label => ({ ...label, title: label.title.trim() })).filter(label => label.title)
  const valid = !visible || trimmed.length === labels.length
  const guides = visible || edits || titles || current?.guides
    ? { visible, labels: trimmed.length ? trimmed : freshGuides(theme).labels }
    : undefined
  return { visible, setVisible, labels, setEdits, valid, guides }
}

export function GuideFields({ draft }: { draft: ReturnType<typeof useGuideDraft> }) {
  const { visible, setVisible, labels, setEdits } = draft
  const hint = useId()
  return <div className="guide-options">
    <button type="button" role="switch" aria-checked={visible} aria-describedby={hint}
      onClick={() => setVisible(!visible)}>Show sections<span aria-hidden="true" /></button>
    <p className="hint" id={hint}>Sections are movable prompts. You can place sticky notes anywhere.</p>
    {visible && <SectionList wrap titles={labels.map(label => label.title)}
      rename={(i, title) => setEdits(labels.map((label, index) => index === i ? { ...label, title } : label))}
      remove={i => setEdits(labels.filter((_, index) => index !== i))}
      add={() => setEdits(appendGuide({ visible, labels }).labels)} />}
  </div>
}

export function ThemeDialog({ access, current, section, save, onClose, busy, error }: {
  access: Access; current: CanvasBoard; section?: number; save: (change: Change) => void
  onClose: () => void; busy: boolean; error: string
}) {
  const custom = section !== undefined
  const [sectionTheme, setSectionTheme] = useState(custom ? current.sections[section].theme : current.theme)
  const [backdrop, setBackdrop] = useState(current.theme)
  const [mode, setMode] = useState(current.mode)
  const [backgroundId, setPhoto] = useState(custom ? null : current.backgroundId)
  const freeform = mode === 'freeform' && !custom
  const theme = freeform ? backdrop : sectionTheme
  const voyage = theme === 'voyage' && !backgroundId && mode === 'fixed'
  const fitsMap = current.sections.length === landmarks.length
  const prompts = useGuideDraft(backdrop, undefined, current)

  function selectTheme(t: Theme) {
    if (freeform) setBackdrop(t)
    else setSectionTheme(t)
    setPhoto(null)
  }

  return <Modal title={custom ? 'Section theme' : 'Board appearance'} onClose={onClose}>
    <form onSubmit={e => {
      e.preventDefault()
      if (custom) save({ action: 'sectionTheme', boardId: current.id, section, theme: theme ?? null })
      else save({ action: 'setTheme', boardId: current.id, theme: theme ?? current.theme, mode, backgroundId,
        ...(freeform && prompts.guides && { guides: prompts.guides }) })
    }}>
      {custom ? <p className="hint">Give “{current.sections[section].title}” its own background.</p>
        : <ModePicker mode={voyage ? 'voyage' : mode} setMode={m => {
          setMode(m)
          if (m === 'freeform' && voyage) setBackdrop('voyage')
          if (m !== 'freeform' && (sectionTheme === 'voyage' || sectionTheme === 'blank')) setSectionTheme('meadow')
        }} onSail={fitsMap ? () => { setMode('fixed'); setSectionTheme('voyage'); setPhoto(null) } : undefined} />}
      {!custom && !freeform && !fitsMap && <p className="hint">For a Sailing retro with five landmarks, choose <b>New board</b>.</p>}
      {voyage && <p className="hint">Your sections keep their titles and notes. In order, they go on the anchor, sun, ship, storm and island.</p>}
      {(custom || mode === 'fixed' || freeform) && <>
        <ThemePicker freeform={freeform} theme={backgroundId ? null : theme} setTheme={selectTheme} />
        {custom ? <button type="button" className="inherit-theme" aria-pressed={!theme} onClick={() => setSectionTheme(null)}>
          {!theme && <Check size={17}/>}Use board theme
        </button> : current.images.length > 0 && <fieldset className="theme-picker photo-picker">
          <legend>Use a board image</legend>
          {current.images.map(image => <div className="photo-choice" key={image.id}>
            <BoardPhoto access={access} boardId={current.id} image={image} />
            <button type="button" aria-label={'Background ' + image.alt} aria-pressed={image.id === backgroundId}
              onClick={() => { setPhoto(image.id); if (voyage) setSectionTheme('meadow') }}>{image.id === backgroundId && <Check size={19}/>}</button>
          </div>)}
        </fieldset>}
      </>}
      {freeform && <GuideFields draft={prompts} />}
      {!custom && <p className="hint">Sets the opening view for everyone. Your notes and canvas positions stay in place.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary wide" disabled={busy || (freeform && !prompts.valid)}>{busy ? 'Saving…' : 'Apply to everyone'}</button>
    </form>
  </Modal>
}
