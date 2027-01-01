import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Grip, ImagePlus, Minus, Palette, PanelsTopLeft, Pencil, Plus } from 'lucide-react'
import type { BoardProps } from './BoardCanvas'
import { BoardPhoto } from './BoardImages'
import { NotePaper } from './CreativeNote'
import { bounds, freeSpace, objects } from './geometry'
import { arrangePins, pinInset, type Pin } from './pins'
import { colors, type Note, type CanvasBoard } from './rooms'
import './fixed.css'

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))

function PinCard({ note, origin, layout, scale, board, presenting, phone, busy, save, open }: BoardProps & {
  note: Note; origin: Pin; layout: ReturnType<typeof arrangePins>; scale: number
}) {
  const start = useRef<{ x: number; y: number; scroll: number; frame: HTMLElement; id: number } | null>(null)
  const moved = useRef(false)
  const [preview, setPreview] = useState<Pin>()
  const { rangeX, rangeY, cardWidth } = layout
  const p = preview ?? origin
  const movable = !presenting && (board.host || (note.mine && !board.locked))
  const directDrag = phone && movable

  function move(x: number, y: number) {
    return { x: clamp(x, rangeX), y: clamp(y, rangeY) }
  }
  async function place(pin: Pin) {
    await save({ action: 'place', id: note.id, left: rangeX ? pin.x / rangeX : note.left ?? .5,
      top: rangeY ? pin.y / rangeY : note.top ?? 0 })
    setPreview(undefined)
  }
  function begin(e: PointerEvent<HTMLButtonElement>) {
    if (busy || !e.isPrimary || e.button !== 0 || start.current) return
    moved.current = false
    const frame = e.currentTarget.closest<HTMLElement>('.pin-scroll')!
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, y: e.clientY, scroll: frame.scrollTop, frame, id: e.pointerId }
  }
  function drag(e: PointerEvent<HTMLButtonElement>) {
    const d = start.current
    if (!d || d.id !== e.pointerId || busy) return
    if (directDrag && !moved.current && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return
    moved.current = true
    const rect = d.frame.getBoundingClientRect()
    if (e.clientY < rect.top + 28) d.frame.scrollTop -= 12
    if (e.clientY > rect.bottom - 28) d.frame.scrollTop += 12
    setPreview(move(origin.x + (e.clientX - d.x) / scale,
      origin.y + (e.clientY - d.y + d.frame.scrollTop - d.scroll) / scale))
  }
  function end(e: PointerEvent<HTMLButtonElement>) {
    if (start.current?.id !== e.pointerId) return
    start.current = null
    if (preview && movable && !busy && e.type === 'pointerup') void place(preview)
    else setPreview(undefined)
  }
  const gestures = { onPointerDown: begin, onPointerMove: drag, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end }
  return <div data-note-id={note.id} className={'pin-card' + (preview ? ' dragging' : '')}
    style={{ left: pinInset + p.x, top: pinInset + p.y, width: cardWidth }}>
    <button className={'sticky ' + note.color} data-movable={directDrag}
      {...(directDrag ? gestures : {})} onClick={e => {
        if (busy || (directDrag && moved.current && e.detail)) return
        open({ type: 'read', note })
      }}>
      <NotePaper note={note} presenting={presenting} />
    </button>
    {movable && !phone &&
      <button className="pin-grip" disabled={busy} aria-label={'Move note by ' + note.name}
        title="Drag or use arrow keys to move this note"
        {...gestures}
        onKeyDown={e => {
          if (!['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(e.key)) return
          e.preventDefault()
          const d = e.shiftKey ? 50 : 15
          void place(move(origin.x + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0),
            origin.y + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0)))
        }}><Grip size={16}/></button>}
  </div>
}

export function PinPanel({ index, scale, ...props }: BoardProps & { index: number; scale: number }) {
  const { current, board, presenting, phone, open } = props
  const frame = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 320, height: 340 })
  const section = current.sections[index]
  const sailing = current.theme === 'voyage'
  const notes = board.notes.filter(n => n.boardId === current.id && n.section === index)
  const host = board.host && !presenting
  const mayPost = !phone && !presenting && (board.host || !board.locked)
  const layout = arrangePins(notes, size.width / scale, size.height / scale)
  const write = () => open({ type: 'write', section: index })

  useLayoutEffect(() => {
    const el = frame.current!
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return <section data-section={index} className={'pin-panel ' + colors[index % colors.length] +
    (section.theme && !sailing ? ' scene ' + section.theme : '')}>
    <div className="pin-title">
      <h2>{section.title}</h2>
      <span className="counter">{notes.length}</span>
      {host && <>
        <button title="Rename section" aria-label={'Rename section ' + (index + 1)}
          onClick={() => open({ type: 'renameSection', section: index })}><Pencil size={16}/></button>
        {!sailing && <button title="Section theme" aria-label={'Section ' + (index + 1) + ' theme'}
          onClick={() => open({ type: 'theme', section: index })}><Palette size={18}/></button>}
      </>}
    </div>
    {phone && current.sections.length > 1 && <div className="pin-dots" role="img"
      aria-label={'Section ' + (index + 1) + ' of ' + current.sections.length}>
      {current.sections.map((_, i) => <span key={i} className={i === index ? 'active' : undefined} />)}
    </div>}
    <div ref={frame} className="pin-scroll">
      {notes.length > 0 ? <div className="pin-field" style={{ minHeight: layout.height, zoom: scale }}>
        {notes.map(note => <PinCard key={note.id} origin={layout.positions.get(note.id)!} {...props} {...{ note, layout, scale }} />)}
      </div> : !phone && <div className="pin-empty">
        {mayPost ? <button className="empty-invite" onClick={write}><Plus size={26}/>Add note</button> :
          <span>{board.locked ? 'No notes yet' : 'Ready for ideas!'}</span>}
      </div>}
    </div>
    {mayPost && notes.length > 0 && <button className="pin-add" onClick={write}><Plus size={18}/>Add note</button>}
  </section>
}

export function nextSpace(current: CanvasBoard, width: number) {
  const { sections, images } = objects(current, [])
  const items = [...sections, ...images]
  const area = bounds(items)
  return freeSpace(items, { x: area.x + area.width / 2, y: area.y + area.height / 2 }, width)
}

export function FixedBoard(props: BoardProps) {
  const { access, board, current, presenting, phone, open, busy } = props
  const host = board.host && !presenting
  const [scale, setScale] = useState(1)
  const [phoneScale, setPhoneScale] = useState(.54)
  const [pinching, setPinching] = useState(false)
  const [active, setActive] = useState(0)
  const [lastPage, setLastPage] = useState(0)
  const previousNotes = useRef(board.notes)
  const strip = useRef<HTMLDivElement>(null)
  const background = current.images.find(i => i.id === current.backgroundId)
  const count = current.sections.length

  function moveTo(index: number) {
    strip.current?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'start', behavior: 'smooth' })
  }

  // Leave one-finger scrolling and section snapping to the browser. Intercept
  // only a pinch, and keep it from moving a note under the first finger.
  useLayoutEffect(() => {
    if (!phone) return
    const el = strip.current!
    let span = 0
    function pinch(e: TouchEvent) {
      if (e.touches.length < 2) {
        span = 0
        if (!e.touches.length) setPinching(false)
        return
      }
      if (e.cancelable) e.preventDefault()
      const [a, b] = e.touches
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      if (!span) setPinching(true)
      else {
        const factor = distance / span
        setPhoneScale(n => Math.max(.34, Math.min(1.8, n * factor)))
      }
      span = distance
    }
    const events = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const
    for (const type of events) el.addEventListener(type, pinch, { passive: false })
    return () => {
      for (const type of events) el.removeEventListener(type, pinch)
      setPinching(false)
    }
  }, [phone])

  // Reveal a new note even when its author used the toolbar to post to
  // another section. Other people's arrivals mustn't move the reader.
  useLayoutEffect(() => {
    const previous = previousNotes.current
    previousNotes.current = board.notes
    if (previous === board.notes) return
    const added = board.notes.find(n => n.mine && n.boardId === current.id && !previous.some(p => p.id === n.id))
    if (!added) return
    const frame = requestAnimationFrame(() => {
      strip.current?.querySelector('[data-note-id="' + added.id + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [board.notes, current.id])

  useLayoutEffect(() => {
    const el = strip.current!
    function update() {
      const max = el.scrollWidth - el.clientWidth
      const step = el.children[1] ? (el.children[1] as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft : 1
      const last = max < 2 ? 0 : Math.min(count - 1, Math.round(max / step))
      setLastPage(last)
      setActive(clamp(Math.round(el.scrollLeft / step), last))
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener('scroll', update)
    update()
    return () => { observer.disconnect(); el.removeEventListener('scroll', update) }
  }, [count])
  function addImage(file?: File) { open({ type: 'addImage', placement: nextSpace(current, 420), file }) }

  return <>
    <div data-surface="fixed" className={'fixed-stage scene ' + current.theme +
      (background ? ' custom-scene' : '') + (phone ? ' phone-fixed' : '')}
      onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault()
        if (host && !busy && e.dataTransfer.files.length) addImage(e.dataTransfer.files[0])
      }}>
      {background && <div className="wallpaper"><BoardPhoto access={access} boardId={current.id} image={background}/></div>}
      {current.images.length > 0 && <div className="photo-row">
        {current.images.map(image => <div className="fixed-photo" key={image.id}>
          <BoardPhoto access={access} boardId={current.id} image={image}/>
          <button aria-label={'Open image ' + image.alt} title={image.alt}
            onClick={() => open({ type: 'photo', imageId: image.id })}/>
        </div>)}
      </div>}
      <div className="pin-strip" ref={strip}>
        {current.sections.map((_, index) => <PinPanel {...props} key={index} index={index}
          busy={busy || pinching} scale={phone ? phoneScale : scale}/>)}
      </div>
      {!phone && lastPage > 0 && <div className="pin-pages">
        <button aria-label="Previous section" disabled={active === 0} onClick={() => moveTo(active - 1)}><ChevronLeft size={18}/></button>
        {current.sections.slice(0, lastPage + 1).map((s, i) => <button key={i} aria-label={'Show ' + s.title}
          aria-pressed={active === i} onClick={() => moveTo(i)}><span /></button>)}
        <button aria-label="Next section" disabled={active === lastPage} onClick={() => moveTo(active + 1)}><ChevronRight size={18}/></button>
      </div>}
    </div>
    {phone && !board.locked && <button className="phone-add" aria-label="New note"
      onClick={() => open({ type: 'write', section: active })}><Plus size={28}/></button>}
    {!phone && <div className="tools fixed-tools">
      <div className="zoom-tools">
        <button className="icon-button" title="Zoom out" aria-label="Zoom out" disabled={scale <= .6}
          onClick={() => setScale(Math.round(scale * 10 - 2) / 10)}><Minus size={18}/></button>
        <button className="zoom-percent" title="Reset zoom" aria-label="Reset zoom" onClick={() => setScale(1)}>{Math.round(scale * 100)}%</button>
        <button className="icon-button" title="Zoom in" aria-label="Zoom in" disabled={scale >= 1.8}
          onClick={() => setScale(Math.round(scale * 10 + 2) / 10)}><Plus size={18}/></button>
      </div>
      {host && <div className="host-tools">
        <button title="Add section" aria-label="Add section" disabled={count >= 8}
          onClick={() => open({ type: 'addSection', placement: nextSpace(current, 432) })}><PanelsTopLeft/><span>Section</span></button>
        <button title="Add image" aria-label="Add image" onClick={() => addImage()}><ImagePlus/><span>Image</span></button>
      </div>}
      {!presenting && (host || !board.locked) &&
        <button className="button primary quick-add" aria-label="New note" onClick={() => open({ type: 'write', section: active })}>
          <Plus size={21}/><span>New note</span>
        </button>}
    </div>}
  </>
}
