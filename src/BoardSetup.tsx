import { useState, type FormEvent } from 'react'
import { Columns3, LayoutGrid, Plus, Rows3, X } from 'lucide-react'
import { ModePicker, ThemePicker } from './ThemePicker'
import { Modal } from './ui'
import { noteId, type CanvasBoard, type BoardMode, type Theme, type Change, type Layout, type Placement } from './rooms'

const layouts = [
  { id: 'columns', icon: Columns3, label: 'Columns' },
  { id: 'grid', icon: LayoutGrid, label: 'Grid' },
  { id: 'rows', icon: Rows3, label: 'Rows' },
] as const

function LayoutPicker({ layout, setLayout }: { layout: Layout; setLayout: (layout: Layout) => void }) {
  return <fieldset className="layout-picker">
    <legend>Section layout</legend>
    {layouts.map(({ id, icon: Icon, label }) =>
      <button type="button" key={id} aria-pressed={layout === id} onClick={() => setLayout(id)}>
        <Icon size={22} />{label}
      </button>)}
  </fieldset>
}

export function SectionFields({ sections, setSections, layout, setLayout, mode, setMode, theme, setTheme }: {
  mode: BoardMode; setMode: (mode: BoardMode) => void; theme: Theme; setTheme: (theme: Theme) => void
  sections: string[]; setSections: (sections: string[]) => void
  layout: Layout; setLayout: (layout: Layout) => void
}) {
  return <>
    <fieldset className="section-list">
      <legend>Board sections <small>{sections.length} / 8</small></legend>
      {sections.map((section, i) => <div className="section-field" key={i}>
        <span className="section-number">{i + 1}</span>
        <input value={section} aria-label={'Section ' + (i + 1)} placeholder="Section title" required maxLength={40}
          onChange={e => setSections(sections.map((s, index) => index === i ? e.target.value : s))} />
        <button className="icon-button" type="button" aria-label={'Remove section ' + (i + 1)} disabled={sections.length === 1}
          onClick={() => setSections(sections.filter((_, index) => index !== i))}><X size={18} /></button>
      </div>)}
      {sections.length < 8 && <button className="text-button" type="button" onClick={() => setSections([...sections, ''])}><Plus size={19} /> Add section</button>}
    </fieldset>
    <div className="board-options">
      <ModePicker {...{ mode, setMode }} />
      {mode === 'fixed' ? <ThemePicker {...{ theme, setTheme }} /> : <LayoutPicker layout={layout} setLayout={setLayout} />}
    </div>
  </>
}

export type SetupDialog =
  | { type: 'newBoard' | 'renameBoard' | 'layout' }
  | { type: 'renameSection'; section: number }
  | { type: 'addSection'; placement: Placement }

export function BoardSetup({ current, dialog, onClose, save, busy, error }: {
  current: CanvasBoard; dialog: SetupDialog; onClose: () => void
  save: (change: Change) => void; busy: boolean; error: string
}) {
  const labels = {
    newBoard: ['New board', 'Create board'], renameBoard: ['Rename board', 'Save name'],
    layout: ['Arrange sections', 'Apply layout'], addSection: ['Add section', 'Add section'],
    renameSection: ['Rename section', 'Save name'],
  }
  const [heading, submitLabel] = labels[dialog.type]
  const isSection = dialog.type === 'addSection' || dialog.type === 'renameSection'
  const [title, setTitle] = useState(dialog.type === 'renameBoard' ? current.title
    : dialog.type === 'renameSection' ? current.sections[dialog.section].title : '')
  const [sections, setSections] = useState(['Highlights', 'Questions'])
  const [layout, setLayout] = useState<Layout>('columns')
  const [mode, setMode] = useState(current.mode)
  const [theme, setTheme] = useState(current.theme)
  const [id] = useState(noteId)
  const boardId = current.id

  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const value = title.trim()
    switch (dialog.type) {
      case 'newBoard': return save({ action: 'newBoard', id, title: value, sections: sections.map(s => s.trim()), layout, mode, theme })
      case 'layout': return save({ action: 'layout', boardId, layout })
      case 'renameBoard': return save({ action: 'renameBoard', boardId, title: value })
      case 'renameSection': return save({ action: 'renameSection', boardId, section: dialog.section, title: value })
      case 'addSection': return save({ action: 'addSection', boardId, title: value, ...dialog.placement })
    }
  }

  return <Modal title={heading} onClose={onClose}>
    <form onSubmit={submit}>
      {dialog.type === 'layout' ? <>
        <p className="hint">Rearrange all sections on this board. Notes stay in their sections.</p>
        <LayoutPicker layout={layout} setLayout={setLayout} />
      </> : <label className="field">
        {isSection ? 'Section name' : 'Board name'}
        <input data-focus value={title} placeholder={isSection ? 'e.g. Ideas for next time' : 'e.g. Day two'}
          required maxLength={isSection ? 40 : 50} onChange={e => setTitle(e.target.value)} />
      </label>}
      {dialog.type === 'newBoard' && <>
        <SectionFields {...{ sections, setSections, layout, setLayout, mode, setMode, theme, setTheme }} />
        <p className="hint">Everyone in this session will switch to the new board. You can return to earlier boards at any time.</p>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="button primary wide" disabled={busy || (dialog.type !== 'layout' && !title.trim()) || sections.some(s => !s.trim())}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </form>
  </Modal>
}
