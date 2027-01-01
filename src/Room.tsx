import { useEffect, useRef, useState } from 'react'
import { Ellipsis, LockKeyhole, Minimize2, Presentation, QrCode, StickyNote, UsersRound } from 'lucide-react'
import { changeRoom, readRoom, RoomError, type Access, type Board, type Change } from './rooms'
import { RoomDialogs, type Dialog } from './RoomDialogs'
import { clearBoardPhotos } from './BoardImages'
import { FixedBoard } from './FixedBoard'
import { VoyageBoard } from './VoyageBoard'
import { LivePointers } from './LivePointers'
import { BoardTabs, type Surface } from './BoardTabs'
import { BoardCanvas } from './BoardCanvas'
import { Brand } from './ui'

interface Props {
  access: Access
  initial?: Board
  exit: (message: string, forget: boolean) => void
}

export function Room({ access, initial, exit }: Props) {
  const [board, setBoard] = useState(initial)
  const [disconnected, setDisconnected] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [viewChoice, setView] = useState<Surface>()
  const [selection, setSelection] = useState<{ id: string; version: number } | null>(() => {
    try { return JSON.parse(sessionStorage.getItem('stickies:view:' + access.code) || 'null') }
    catch { return null }
  })
  const [editingId, setEditingId] = useState('')
  const [layoutKey, setLayoutKey] = useState(0)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const revision = useRef(initial?.revision)
  const active = useRef(true)

  const chosen = selection && selection.version === board?.focusVersion ? selection.id : board?.focusBoardId
  const current = board?.boards.find(b => b.id === chosen) ?? board?.boards[0]
  const editing = board?.boards.find(b => b.id === editingId) ?? current
  const defaultView = current?.mode === 'fixed' ? 'fixed' : window.innerWidth < 700 ? 'list' : 'canvas'
  const selectedView = viewChoice ?? defaultView
  const view = presenting && selectedView === 'list' ? current?.mode ?? 'canvas' : selectedView
  useEffect(() => setView(undefined), [current?.id, current?.mode, board?.focusVersion])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  function select(id: string) {
    if (!board) return
    const selected = { id, version: board.focusVersion }
    setSelection(selected)
    try { sessionStorage.setItem('stickies:view:' + access.code, JSON.stringify(selected)) }
    catch { /* Browsing can continue without remembering this tab on refresh. */ }
  }

  function apply(next: Board) {
    // An in-flight poll can arrive after a newer response to a write.
    if (revision.current !== undefined && next.revision <= revision.current) return
    revision.current = next.revision
    setBoard(next)
  }

  useEffect(() => {
    active.current = true
    let timer: number
    let polling = false
    let failures = 0
    async function poll() {
      clearTimeout(timer)
      if (document.hidden || polling || !active.current) return
      polling = true
      try {
        const result = await readRoom(access, revision.current)
        if (!active.current) return
        if (!('unchanged' in result)) apply(result)
        failures = 0
        setDisconnected(false)
      } catch (err) {
        if (!active.current) return
        if (err instanceof RoomError && err.expired) {
          return exit('This session has ended or expired.', true)
        }
        failures++
        setDisconnected(true)
      } finally { polling = false }
      timer = window.setTimeout(poll, Math.min(1500 * 2 ** failures, 12000))
    }
    void poll()
    document.addEventListener('visibilitychange', poll)
    window.addEventListener('online', poll)
    return () => {
      active.current = false
      clearBoardPhotos()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', poll)
      window.removeEventListener('online', poll)
      if (document.fullscreenElement) void document.exitFullscreen()
    }
  }, [access.code, access.token])

  useEffect(() => {
    if (!presenting) return
    function endFullscreen() {
      if (!document.fullscreenElement) setPresenting(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setPresenting(false)
    }
    document.addEventListener('fullscreenchange', endFullscreen)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', endFullscreen)
      window.removeEventListener('keydown', escape)
    }
  }, [presenting])

  function toggleDisplay() {
    if (presenting) {
      if (document.fullscreenElement) void document.exitFullscreen()
    } else {
      // The in-page display still works where native fullscreen is unavailable.
      void document.documentElement.requestFullscreen?.().catch(() => {})
    }
    setPresenting(!presenting)
  }

  function open(value: Dialog | null) {
    if (busy && value) return
    // Keep a note draft tied to its original board when the host switches the group.
    if (value && !dialog && current) setEditingId(current.id)
    setDialog(value)
    setError('')
  }

  async function save(change: Change) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await changeRoom(access, change)
      if (!active.current) return
      if ('ended' in result) return exit('Session ended. All boards, images and notes were deleted.', true)
      if (change.action === 'layout') {
        setLayoutKey(n => n + 1)
        setView('canvas')
      }
      if (change.action === 'setTheme') setView(change.mode)
      if (change.action === 'focus') setNotice('Everyone has been brought to this board.')
      apply(result)
      setDisconnected(false)
      open(null)
    } catch (err) {
      if (!active.current) return
      if (err instanceof RoomError && err.expired) return exit('This session has ended or expired.', true)
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  if (!board || !current || !editing) return <main className="loading" role="status">
    <Brand/><p>{disconnected ? 'Trying to reconnect to your board…' : 'Opening your board…'}</p>
  </main>

  const noteCount = board.notes.filter(note => note.boardId === current.id).length
  const FixedView = current.theme === 'voyage' && !current.backgroundId && current.sections.length === 5 ? VoyageBoard : FixedBoard
  const boardProps = { board, access, current, presenting, busy, open, save }
  return <main className={'room' + (presenting ? ' presenting' : '')}>
    <header className="board-bar">
      {!presenting && <Brand />}
      <div className="room-heading">
        <h1>{board.title}</h1>
        <div className="stats">
          <span className={disconnected ? 'connection offline' : 'connection'}>{disconnected ? 'Reconnecting…' : 'Live'}</span>
          <span><UsersRound size={15} />{board.memberCount} joined</span>
          <span><StickyNote size={15} />{noteCount} {noteCount === 1 ? 'note' : 'notes'}</span>
        </div>
      </div>
      <div className="room-controls">
        <div id="live-peers" />
        <button className="code-button" title="Invite to session" aria-label={'Invite to session, room code ' + board.code} onClick={() => open({type:'share'})}>
          <QrCode size={23} /><span>{board.code}</span>
        </button>
        <button className="button primary present-button" onClick={toggleDisplay} aria-label={presenting ? 'Exit presentation' : 'Present'}>
          {presenting ? <Minimize2 size={20} /> : <Presentation size={20} />}<span>{presenting ? 'Exit' : 'Present'}</span>
        </button>
        {!presenting && <button className="icon-button" aria-label="Session menu" title="Session menu" onClick={() => open({type:'settings'})}><Ellipsis /></button>}
      </div>
    </header>
    <BoardTabs {...{ board, current, view, select, open, presenting, busy, setView }}
      focus={() => save({ action: 'focus', boardId: current.id })} />
    {board.locked && <div className="pause-bar" role="status">
      <LockKeyhole size={16} />Posting is paused
      {board.host && !presenting && <button onClick={() => open({type:'settings'})}>Manage</button>}
    </div>}
    {view === 'fixed'
      ? <FixedView key={current.id} {...boardProps} />
      : <BoardCanvas key={[current.id, presenting, view, layoutKey].join('-')} list={view === 'list'} {...boardProps} />}
    <LivePointers key={'live-' + current.id} channel={current.cursorChannel} name={board.name} surface={view} />
    {!dialog && (error || notice) && <button className="room-toast" role={error ? 'alert' : 'status'}
      onClick={() => { setError(''); setNotice('') }}>{error || notice}</button>}
    {dialog && <RoomDialogs key={dialog.type} current={editing} {...{ access, board, dialog, busy, open, save, error, presenting }}
      leave={() => exit('', !board.host)} />}
  </main>
}
