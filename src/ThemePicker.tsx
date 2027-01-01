import { useState } from 'react'
import { BringToFront, Check, PanelsTopLeft } from 'lucide-react'
import { BoardPhoto } from './BoardImages'
import { Modal } from './ui'
import { themes, type Access, type BoardMode, type CanvasBoard, type Change, type Theme } from './rooms'
import { landmarks } from './voyage'
import sailing from '/themes/voyage.webp'
import './voyage-setup.css'

const labels = { meadow: 'Meadow', ocean: 'Ocean', cosmos: 'Cosmos', cork: 'Corkboard' }

export function ModePicker({ mode, setMode, onSail }: {
  mode: BoardMode | 'voyage'; setMode: (mode: BoardMode) => void; onSail?: () => void
}) {
  return <fieldset className="layout-picker mode-picker">
    <legend>Board view</legend>
    <button type="button" aria-pressed={mode === 'fixed'} onClick={() => setMode('fixed')}>
      <PanelsTopLeft size={19}/>Fixed sections
    </button>
    <button type="button" aria-pressed={mode === 'canvas'} onClick={() => setMode('canvas')}>
      <BringToFront size={19}/>Free canvas
    </button>
    {onSail && <button type="button" className="sailing-choice" aria-label="Sailing retro"
      aria-pressed={mode === 'voyage'} onClick={onSail}>
      <img src={sailing} alt="" />
      <span><strong>Sailing retro</strong>Five landmarks on one map</span>
      {mode === 'voyage' && <Check size={20} />}
    </button>}
  </fieldset>
}

export function ThemePicker({ theme, setTheme }: { theme?: Theme | null; setTheme: (t: Theme) => void }) {
  return <fieldset className="theme-picker">
    <legend>Theme</legend>
    {themes.map(id => <button type="button" key={id} aria-pressed={id === theme} onClick={() => setTheme(id)}>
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
  const [theme, setTheme] = useState(custom ? current.sections[section].theme : current.theme)
  const [mode, setMode] = useState(current.mode)
  const [backgroundId, setPhoto] = useState(custom ? null : current.backgroundId)
  const voyage = theme === 'voyage' && !backgroundId && mode === 'fixed'
  const fitsMap = current.sections.length === landmarks.length
  return <Modal title={custom ? 'Section theme' : 'Board appearance'} onClose={onClose}>
    <form onSubmit={e => {
      e.preventDefault()
      if (custom) save({ action: 'sectionTheme', boardId: current.id, section, theme: theme ?? null })
      else save({ action: 'setTheme', boardId: current.id, theme: theme ?? current.theme, mode, backgroundId })
    }}>
      {custom ? <p className="hint">Give “{current.sections[section].title}” its own background.</p>
        : <ModePicker mode={voyage ? 'voyage' : mode} setMode={m => {
          setMode(m)
          if (theme === 'voyage') setTheme('meadow')
        }} onSail={fitsMap ? () => { setMode('fixed'); setTheme('voyage'); setPhoto(null) } : undefined} />}
      {!custom && !fitsMap && <p className="hint">For a Sailing retro with five landmarks, choose <b>New board</b>.</p>}
      {voyage && <p className="hint">Your sections keep their titles and notes. In order, they go on the anchor, sun, ship, storm and island.</p>}
      {(custom || mode === 'fixed') && <>
        <ThemePicker theme={backgroundId ? null : theme} setTheme={t => { setTheme(t); setPhoto(null) }} />
        {custom ? <button type="button" className="inherit-theme" aria-pressed={!theme} onClick={() => setTheme(null)}>
          {!theme && <Check size={17}/>}Use board theme
        </button> : current.images.length > 0 && <fieldset className="theme-picker photo-picker">
          <legend>Use a board image</legend>
          {current.images.map(image => <div className="photo-choice" key={image.id}>
            <BoardPhoto access={access} boardId={current.id} image={image} />
            <button type="button" aria-label={'Background ' + image.alt} aria-pressed={image.id === backgroundId}
              onClick={() => { setPhoto(image.id); if (theme === 'voyage') setTheme('meadow') }}>{image.id === backgroundId && <Check size={19}/>}</button>
          </div>)}
        </fieldset>}
      </>}
      {!custom && <p className="hint">Sets the opening view for everyone. Your notes and canvas positions stay in place.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary wide" disabled={busy}>{busy ? 'Saving…' : 'Apply to everyone'}</button>
    </form>
  </Modal>
}
