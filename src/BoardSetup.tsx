import { useState, type FormEvent } from 'react'
import { Columns3, LayoutGrid, Plus, Rows3, X } from 'lucide-react'
import { ModePicker, ThemePicker } from './ThemePicker'
import { Modal } from './ui'
import { noteId, type CanvasBoard, type BoardMode, type Theme, type Change, type Layout, type Placement } from './rooms'
import { landmarks } from './voyage'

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

// Keep drafts separate so trying another view preserves the host's work.
export function useBoardDraft(initial: string[], initialMode: BoardMode, initialTheme: Theme) {
  const [sections, setSections] = useState(initial)
  const [questions, setQuestions] = useState(() => landmarks.map(item => item.question))
  const [layout, setLayout] = useState<Layout>('columns')
  const [theme, setTheme] = useState<Theme>(initialTheme === 'voyage' || initialTheme === 'blank' ? 'meadow' : initialTheme)
  const [backdrop, setBackdrop] = useState<Theme>(initialMode === 'freeform' ? initialTheme : 'blank')
  const [view, setView] = useState<BoardMode | 'voyage'>(initialMode === 'fixed' && initialTheme === 'voyage' ? 'voyage' : initialMode)
  const voyage = view === 'voyage'
  const freeform = view === 'freeform'
  const settings = {
    mode: view === 'voyage' ? 'fixed' as const : view,
    theme: freeform ? backdrop : voyage ? 'voyage' as const : theme,
    layout: freeform ? 'columns' as const : layout,
    sections: freeform ? ['Notes'] : voyage ? questions.map((q, i) => landmarks[i].name + ' · ' + q.trim()) : sections.map(s => s.trim()),
  }
  const valid = freeform || (voyage ? questions : sections).every(value => value.trim())
  function selectView(next: BoardMode | 'voyage') {
    if (voyage && next === 'freeform') setBackdrop('voyage')
    setView(next)
  }
  return { settings, valid, view, selectView, sections, setSections, questions, setQuestions, setTheme, setBackdrop, setLayout }
}

export function SectionFields({ draft }: { draft: ReturnType<typeof useBoardDraft> }) {
  const { sections, setSections, questions, setQuestions, view, selectView, settings, setLayout, setTheme, setBackdrop } = draft
  return <>
    <div className="board-options">
      <ModePicker mode={view} setMode={selectView} onSail={() => selectView('voyage')} />
      {view === 'fixed' && <ThemePicker theme={settings.theme} setTheme={setTheme} />}
      {view === 'canvas' && <LayoutPicker layout={settings.layout} setLayout={setLayout} />}
      {view === 'freeform' && <p className="hint">Everyone can add sticky notes and drag them anywhere on the board. Pan and zoom for more space.</p>}
    </div>
    {view === 'freeform' ? <ThemePicker freeform theme={settings.theme} setTheme={setBackdrop} />
    : view === 'voyage' ? <fieldset className="voyage-questions">
      <legend>Landmark questions</legend>
      {landmarks.map(({ name, question }, i) => <label key={name}>
        <span>{name}</span>
        <textarea rows={2} value={questions[i]} placeholder={question} required maxLength={40 - name.length - 3}
          aria-label={name + ' question'} onChange={e => setQuestions(questions.map((q, index) => index === i ? e.target.value : q))} />
      </label>)}
    </fieldset> : <fieldset className="section-list">
      <legend>Board sections <small>{sections.length} / 8</small></legend>
      {sections.map((section, i) => <div className="section-field" key={i}>
        <span className="section-number">{i + 1}</span>
        <input value={section} aria-label={'Section ' + (i + 1)} placeholder="Section title" required maxLength={40}
          onChange={e => setSections(sections.map((s, index) => index === i ? e.target.value : s))} />
        <button className="icon-button" type="button" aria-label={'Remove section ' + (i + 1)} disabled={sections.length === 1}
          onClick={() => setSections(sections.filter((_, index) => index !== i))}><X size={18} /></button>
      </div>)}
      {sections.length < 8 && <button className="text-button" type="button" onClick={() => setSections([...sections, ''])}><Plus size={19} /> Add section</button>}
    </fieldset>}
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
  const draft = useBoardDraft(['Highlights', 'Questions'], current.mode, current.theme)
  const [id] = useState(noteId)
  const boardId = current.id

  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const value = title.trim()
    switch (dialog.type) {
      case 'newBoard': return save({ action: 'newBoard', id, title: value, ...draft.settings })
      case 'layout': return save({ action: 'layout', boardId, layout: draft.settings.layout })
      case 'renameBoard': return save({ action: 'renameBoard', boardId, title: value })
      case 'renameSection': return save({ action: 'renameSection', boardId, section: dialog.section, title: value })
      case 'addSection': return save({ action: 'addSection', boardId, title: value, ...dialog.placement })
    }
  }

  return <Modal title={heading} onClose={onClose}>
    <form onSubmit={submit}>
      {dialog.type === 'layout' ? <>
        <p className="hint">Rearrange all sections on this board. Notes stay in their sections.</p>
        <LayoutPicker layout={draft.settings.layout} setLayout={draft.setLayout} />
      </> : <label className="field">
        {isSection ? 'Section name' : 'Board name'}
        <input data-focus value={title} placeholder={isSection ? 'e.g. Ideas for next time' : 'e.g. Day two'}
          required maxLength={isSection ? 40 : 50} onChange={e => setTitle(e.target.value)} />
      </label>}
      {dialog.type === 'newBoard' && <>
        <SectionFields draft={draft} />
        <p className="hint">Everyone in this session will switch to the new board. You can return to earlier boards at any time.</p>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="button primary wide" disabled={busy || (dialog.type !== 'layout' && !title.trim()) || !draft.valid}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </form>
  </Modal>
}
