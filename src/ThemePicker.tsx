import { useState } from 'react'
import { BringToFront, Check, Move, PanelsTopLeft } from 'lucide-react'
import { BoardPhoto } from './BoardImages'
import { Modal } from './ui'
import { themes, type Access, type BoardMode, type CanvasBoard, type Change, type Theme } from './rooms'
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

  function selectTheme(t: Theme) {
    if (freeform) setBackdrop(t)
    else setSectionTheme(t)
    setPhoto(null)
  }

  return <Modal title={custom ? 'Section theme' : 'Board appearance'} onClose={onClose}>
    <form onSubmit={e => {
      e.preventDefault()
      if (custom) save({ action: 'sectionTheme', boardId: current.id, section, theme: theme ?? null })
      else save({ action: 'setTheme', boardId: current.id, theme: theme ?? current.theme, mode, backgroundId })
    }}>
      {custom ? <p className="hint">Give “{current.sections[section].title}” its own background.</p>
        : <ModePicker mode={voyage ? 'voyage' : mode} setMode={m => {
          setMode(m)
          if (m === 'freeform' && voyage) setBackdrop('voyage')
          if (m !== 'freeform' && (sectionTheme === 'voyage' || sectionTheme === 'blank')) setSectionTheme('meadow')
        }} onSail={fitsMap ? () => { setMode('fixed'); setSectionTheme('voyage'); setPhoto(null) } : undefined} />}
      {freeform && <p className="hint">Drag sticky notes anywhere. Your sections are hidden until you switch back to a section view.</p>}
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
      {!custom && <p className="hint">Sets the opening view for everyone. Your notes and canvas positions stay in place.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary wide" disabled={busy}>{busy ? 'Saving…' : 'Apply to everyone'}</button>
    </form>
  </Modal>
}
