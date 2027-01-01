import { useEffect, useRef } from 'react'
import { BringToFront, GalleryVerticalEnd, LayoutList, Palette, PanelsTopLeft, Pencil, Plus, UsersRound } from 'lucide-react'
import type { Board, CanvasBoard } from './rooms'
import type { Dialog } from './RoomDialogs'

const views = [
  { view: 'fixed', label: 'Fixed sections', icon: PanelsTopLeft },
  { view: 'canvas', label: 'Canvas', icon: BringToFront },
  { view: 'list', label: 'List', icon: LayoutList },
] as const
export type Surface = (typeof views)[number]['view']

interface Props {
  board: Board
  current: CanvasBoard
  select: (id: string) => void
  view: Surface
  setView: (v: Surface) => void
  open: (dialog: Dialog) => void
  focus: () => void
  presenting: boolean
  busy: boolean
}

export function BoardTabs({ board, current, select, view, setView, open, focus, presenting, busy }: Props) {
  const strip = useRef<HTMLElement>(null)
  useEffect(() => {
    strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current.id])
  const editable = board.host && !presenting
  if (presenting && board.boards.length === 1) return null
  return <div className="board-strip">
    <nav ref={strip} aria-label="Boards">
      {board.boards.map(page => <div key={page.id} className={'board-tab' + (page.id === current.id ? ' selected' : '')}>
        <button type="button" onClick={() => select(page.id)} aria-pressed={page.id === current.id} title={page.title}>
          <GalleryVerticalEnd size={17} /><span>{page.title}</span>
        </button>
        {editable && current.id === page.id && <button aria-label="Rename board" title="Rename board"
          onClick={() => open({ type: 'renameBoard' })}><Pencil size={14} /></button>}
      </div>)}
    </nav>
    {editable && board.boards.length < 12 &&
      <button className="strip-action add-board" aria-label="New board" title="New board" onClick={() => open({ type: 'newBoard' })}>
        <Plus size={18} /><span>New board</span></button>}
    <div className="view-actions">
      {board.host && board.boards.length > 1 &&
        <button className="strip-action focus-board" disabled={busy} title="Bring everyone to this board" aria-label="Bring everyone here" onClick={focus}>
          <UsersRound size={18} /><span>Bring everyone here</span></button>}
      {editable && <button className="strip-action theme-button" onClick={() => open({ type: 'theme' })}
        aria-label="Board theme" title="Board appearance"><Palette size={19}/><span>Theme</span></button>}
      {!presenting && <div role="group" aria-label="Your view" className="view-options">
        {views.map(({ view: id, label, icon: Icon }) => {
          if (current.mode === 'freeform' && id === 'fixed') return null
          const name = current.mode === 'freeform' && id === 'canvas' ? 'Free-form' : label
          return <button key={id} onClick={() => setView(id)}
            title={name + ' view'} aria-pressed={view === id} aria-label={name + ' view'}>
            <Icon size={18}/><span>{name}</span>
          </button>
        })}
      </div>}
    </div>
  </div>
}
