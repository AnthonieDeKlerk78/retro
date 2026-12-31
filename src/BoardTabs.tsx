import { useEffect, useRef } from 'react'
import { BringToFront, GalleryVerticalEnd, LayoutList, Pencil, Plus, UsersRound } from 'lucide-react'
import type { Board, CanvasBoard } from './rooms'
import type { Dialog } from './RoomDialogs'

interface Props {
  board: Board
  current: CanvasBoard
  select: (id: string) => void
  list: boolean
  toggle: () => void
  open: (dialog: Dialog) => void
  focus: () => void
  presenting: boolean
  busy: boolean
}

export function BoardTabs({ board, current, select, list, toggle, open, focus, presenting, busy }: Props) {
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
      {!presenting && <button className="strip-action view-switch" onClick={toggle}
        title={list ? 'Canvas view' : 'List view'} aria-label={list ? 'Canvas view' : 'List view'}>
        {list ? <BringToFront size={18}/> : <LayoutList size={18}/>}<span>{list ? 'Canvas' : 'List'}</span>
      </button>}
    </div>
  </div>
}
