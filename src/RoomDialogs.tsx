import { useState, type FormEvent } from 'react'
import { Check, Copy, Download, DoorOpen, LockKeyhole, LockKeyholeOpen, Pencil, Trash2, UserRound } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Modal } from './ui'
import { colors, noteId, type Board, type Change, type Note, type Access, type CanvasBoard, type Placement } from './rooms'
import { BoardSetup, type SetupDialog } from './BoardSetup'
import { BoardPhoto, ImageUpload } from './BoardImages'
import { downloadBoard } from './markdown'

export type Dialog =
  | SetupDialog
  | { type: 'addImage'; placement: Placement; file?: File }
  | { type: 'photo' | 'removeImage'; imageId: string }
  | { type: 'share' | 'settings' | 'leave' | 'end' }
  | { type: 'write'; section: number; note?: Note }
  | { type: 'read' | 'remove'; note: Note }

interface Props {
  dialog: Dialog
  open: (dialog: Dialog | null) => void
  board: Board
  current: CanvasBoard
  access: Access
  busy: boolean
  error: string
  leave: () => void
  save: (change: Change) => void
  presenting: boolean
}

function Invite({ code, onClose }: { code: string; onClose: () => void }) {
  const [status, setStatus] = useState<'copy' | 'copied' | 'manual'>('copy')
  const link = location.origin + location.pathname + '#join=' + code
  const localOnly = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setStatus('copied')
    } catch { setStatus('manual') }
  }
  return <Modal title="Invite to session" onClose={onClose} className="invite">
    <p>Enter this room code{!localOnly && ' or scan the QR code'} to join.</p>
    <strong className="share-code">{code}</strong>
    {localOnly
      ? <p className="info">This preview link only works on this computer. To share over Wi-Fi, open the site using its network address.</p>
      : <QRCodeSVG value={link} size={204} level="M" marginSize={2} title="Scan to join the session" />}
    <p className="hint">Anyone with this code can see the board. Share it only with your group.</p>
    {status === 'manual'
      ? <input aria-label="Invitation link" value={link} readOnly onFocus={e => e.target.select()} />
      : <button className="button primary wide" onClick={copy}>{status === 'copied' ? <><Check size={20} /> Link copied</> : <><Copy size={20} /> Copy invite link</>}</button>}
  </Modal>
}

function Composer({ current, dialog, onClose, save, busy, error }: Omit<Props, 'dialog' | 'open' | 'leave' | 'presenting' | 'board' | 'access'> & {
  dialog: Extract<Dialog, { type: 'write' }>; onClose: () => void
}) {
  const { note } = dialog
  const [section, setSection] = useState(dialog.section)
  const [message, setMessage] = useState(note?.message || '')
  const [color, setColor] = useState(note?.color ?? colors[section % colors.length])
  const [id] = useState(() => note?.id || noteId())

  function post(e: FormEvent) {
    e.preventDefault()
    if (!message.trim() || busy) return
    const data = { id, message: message.trim(), color }
    save(note ? { action: 'edit', ...data } : { action: 'add', boardId: current.id, ...data, section })
  }

  return <Modal title={note ? 'Edit note' : 'Add a note'} onClose={onClose} className="composer">
    <form onSubmit={post}>
      <label className="field">Section
        <select value={section} disabled={!!note} onChange={e => setSection(Number(e.target.value))}>
          {current.sections.map((s, i) => <option key={i} value={i}>{s.title}</option>)}
        </select>
      </label>
      <fieldset className="swatches"><legend>Note color</legend>
        {colors.map(c => <button key={c} type="button" aria-label={c} title={c} className={c} aria-pressed={color === c} onClick={() => setColor(c)}>
          {color === c && <Check size={21} />}</button>)}
      </fieldset>
      <div className={'writing-pad ' + color}>
        <textarea data-focus value={message} aria-label="Your note" placeholder="Write your note…" maxLength={240} required
          onChange={e => setMessage(e.target.value)} dir="auto" />
        <small>{message.length} / 240</small>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button primary wide" type="submit" disabled={busy || !message.trim()}>{busy ? 'Saving…' : note ? 'Save changes' : 'Post note'}</button>
    </form>
  </Modal>
}

export function RoomDialogs({ dialog, board, current, access, open, busy, save, error, leave, presenting }: Props) {
  const close = () => { if (!busy) open(null) }
  const warning = error && <p role="alert" className="error">{error}</p>
  const { host, locked } = board
  if (dialog.type === 'share') return <Invite code={board.code} onClose={close} />
  if (dialog.type === 'write') return <Composer {...{current, dialog, save, busy, error}} onClose={close} />
  if (dialog.type === 'newBoard' || dialog.type === 'renameBoard' || dialog.type === 'layout' ||
      dialog.type === 'addSection' || dialog.type === 'renameSection') {
    return <BoardSetup {...{ current, dialog, save, busy, error }} onClose={close} />
  }
  if (dialog.type === 'addImage') {
    return <ImageUpload onClose={close} file={dialog.file} {...{ busy, error }} onAdd={image =>
      save({ action: 'addImage', boardId: current.id, ...dialog.placement, ...image,
        width: Math.max(120, Math.min(dialog.placement.width, Math.round(480 * image.ratio))) })} />
  }
  if (dialog.type === 'photo' || dialog.type === 'removeImage') {
    const image = current.images.find(item => item.id === dialog.imageId)
    if (!image) return <Modal title="Image removed" onClose={close}><p>This image is no longer on the board.</p></Modal>
    if (dialog.type === 'photo') return <Modal title={image.alt} onClose={close} className="view-photo">
      <BoardPhoto access={access} boardId={current.id} image={image} />
      {host && !presenting && <button className="text-button danger-text" onClick={() => open({ type: 'removeImage', imageId: image.id })}>
        <Trash2 size={17} />Remove image</button>}
    </Modal>
    return <Modal title="Remove image?" onClose={close}>
      <p>This image will be removed from the board for everyone.</p>
      {warning}
      <div className="confirm-actions">
        <button className="button secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className="button danger" disabled={busy}
          onClick={() => save({ action: 'removeImage', boardId: current.id, imageId: image.id })}>Remove</button>
      </div>
    </Modal>
  }
  if (dialog.type === 'settings') {
    return <Modal title="Session menu" onClose={close}>
      <div className="identity"><UserRound size={18} /><b>{board.name}</b>{host && <span>Host</span>}</div>
      <p className="hint">
        Expires {new Date(board.expiresAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.</p>
      {warning}
      <div className="menu-list">
        {host && <>
          <button disabled={busy} onClick={() => save({ action: 'lock', locked: !locked })}>
            {locked ? <LockKeyholeOpen/> : <LockKeyhole/>}{locked ? 'Resume posting' : 'Pause posting'}
          </button>
          <button onClick={() => downloadBoard(board)}><Download/>Download Markdown</button>
        </>}
        <button onClick={() => open({ type: 'leave' })}><DoorOpen/>Leave session</button>
        {host && <button className="danger-text" onClick={() => open({ type: 'end' })}><Trash2/>End session</button>}
      </div>
    </Modal>
  }
  if (dialog.type === 'read') {
    const note = board.notes.find(n => n.id === dialog.note.id)
    if (!note) return <Modal title="Note removed" onClose={close}><p>This note is no longer on the board.</p></Modal>
    return <Modal title={current.sections[note.section].title} onClose={close} className="read-note">
      <div className={'sticky ' + note.color}>
        <div className="message" dir="auto">{note.message}</div>
        <div className="author" dir="auto">{note.name}</div>
      </div>
      {!presenting && (host || (note.mine && !locked)) && <div className="note-actions">
        <button className="text-button danger-text" onClick={() => open({ type: 'remove', note })}><Trash2 size={17}/>Remove note</button>
        {note.mine && <button className="text-button" onClick={() => open({ type: 'write', section: note.section, note })}><Pencil size={17}/>Edit note</button>}
      </div>}
    </Modal>
  }
  const ending = dialog.type === 'end'
  const leaving = dialog.type === 'leave'
  return <Modal title={ending ? 'End this session?' : leaving ? 'Leave this session?' : 'Remove this note?'} onClose={close}>
    <p className="confirm-text">{ending ? 'This will delete all boards, notes, and images for everyone. Download the notes first if you want a copy. Markdown includes image descriptions only.'
      : leaving ? (host ? 'Return as host from this tab. Keep the tab open to keep your host controls.' : 'Your notes will stay on the board. If you rejoin, you won’t be able to edit them.')
      : 'Everyone will lose access to this note. This can’t be undone.'}</p>
    {ending && <button className="text-button" onClick={() => downloadBoard(board)}><Download size={17} />Download Markdown</button>}
    {warning}
    <div className="confirm-actions">
      <button className="button secondary" disabled={busy} onClick={close}>Cancel</button>
      <button className="button danger" disabled={busy} onClick={() => {
        if (dialog.type === 'remove') save({ action: 'remove', id: dialog.note.id })
        else if (ending) save({ action: 'end' })
        else leave()
      }}>{ending ? 'End session' : leaving ? 'Leave' : 'Remove'}</button>
    </div>
  </Modal>
}
