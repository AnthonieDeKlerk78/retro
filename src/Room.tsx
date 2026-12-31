import { useEffect, useRef, useState } from 'react'
import { Ellipsis, LockKeyhole, Minimize2, Presentation, QrCode, StickyNote, UsersRound } from 'lucide-react'
import { changeRoom, readRoom, RoomError, type Access, type Board, type Change } from './rooms'
import { RoomDialogs, type Dialog } from './RoomDialogs'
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const revision = useRef(initial?.revision)
  const active = useRef(true)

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
      if ('ended' in result) return exit('Session ended. The board and its notes were deleted.', true)
      apply(result)
      setDisconnected(false)
      open(null)
    } catch (err) {
      if (!active.current) return
      if (err instanceof RoomError && err.expired) return exit('This session has ended or expired.', true)
      setError((err as Error).message)
    } finally { setBusy(false) }
  }

  if (!board) return <main className="loading" role="status">
    <Brand/><p>{disconnected ? 'Trying to reconnect to your board…' : 'Opening your board…'}</p>
  </main>

  return <main className={'room' + (presenting ? ' presenting' : '')}>
    <header className="board-bar">
      {!presenting && <Brand />}
      <div className="room-heading">
        <h1>{board.title}</h1>
        <div className="stats">
          <span className={disconnected ? 'connection offline' : 'connection'}>{disconnected ? 'Reconnecting…' : 'Live'}</span>
          <span><UsersRound size={15} />{board.memberCount} joined</span>
          <span><StickyNote size={15} />{board.notes.length} {board.notes.length === 1 ? 'note' : 'notes'}</span>
        </div>
      </div>
      <div className="room-controls">
        <button className="code-button" title="Invite to session" aria-label={'Invite to session, room code ' + board.code} onClick={() => open({type:'share'})}>
          <QrCode size={23} /><span>{board.code}</span>
        </button>
        <button className="button primary present-button" onClick={toggleDisplay} aria-label={presenting ? 'Exit presentation' : 'Present'}>
          {presenting ? <Minimize2 size={20} /> : <Presentation size={20} />}<span>{presenting ? 'Exit' : 'Present'}</span>
        </button>
        {!presenting && <button className="icon-button" aria-label="Session menu" title="Session menu" onClick={() => open({type:'settings'})}><Ellipsis /></button>}
      </div>
    </header>
    {board.locked && <div className="pause-bar" role="status">
      <LockKeyhole size={16} />Posting is paused
      {board.host && !presenting && <button onClick={() => open({type:'settings'})}>Manage</button>}
    </div>}
    <BoardCanvas key={String(presenting)} board={board} presenting={presenting}
      onOpen={(section, note) => open(note ? {type:'read', note} : {type:'write', section})} />
    {dialog && <RoomDialogs key={dialog.type} {...{ board, dialog, busy, open, save, error, presenting }}
      leave={() => exit('', !board.host)} />}
  </main>
}
