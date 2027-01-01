import { useEffect, useRef, type ReactNode } from 'react'
import { CircleHelp, X } from 'lucide-react'
import sticker from '/sticky.svg'

export function Brand() {
  return <a className="brand" href="#" aria-label="Stickies home"><img src={sticker} width="46" height="46" alt="" />Stickies</a>
}

export function Header({ onHelp }: { onHelp: () => void }) {
  return <header className="site-header">
    <Brand />
    <button type="button" className="help-link" onClick={onHelp}><CircleHelp size={20} />How it works</button>
  </header>
}

export function Modal({ title, onClose, children, className = '' }: {
  title: string; onClose: () => void; children: ReactNode; className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog className={'panel modal ' + className} ref={ref} aria-labelledby="dialog-title"
      onCancel={e => { e.preventDefault(); onClose() }}
      onClick={e => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose()
      }}>
      <div className="modal-heading">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X /></button>
      </div>
      {children}
    </dialog>
  )
}

export function Help({ onClose }: { onClose: () => void }) {
  return <Modal title="How it works" onClose={onClose}>
    <ol className="instructions">
      <li><div><b>Start a session</b><p>Choose a structured or free-form board. In free-form, turn on Show sections for movable prompts. Tap open space and choose Note here to place a sticky.</p></div></li>
      <li><div><b>Join the room</b><p>Scan the QR code or enter the room code. Use a nickname. Others on the board can see where you point or tap.</p></div></li>
      <li><div><b>Add a note</b><p>Tap +, write an idea and pick your badge. Choose a sticker or draw one with the pencil. On a free-form board, drag your sticky anywhere.</p></div></li>
      <li><div><b>See the big picture</b><p>Pinch to zoom or tap a note to read it. Choose Present for a full-screen board with a QR code you can hide once everyone joins.</p></div></li>
    </ol>
    <p className="info">Anyone with the code can join. Keep it in your group and leave private details out of notes. Sessions expire after 24 hours.</p>
    <button className="button primary wide" onClick={onClose}>Got it</button>
  </Modal>
}
