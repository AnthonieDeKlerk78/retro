import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowDownRight, Expand, GripVertical, ImagePlus, LayoutGrid, Maximize, Minus, Move, PanelsTopLeft, Pencil, Plus, StickyNote } from 'lucide-react'
import { colors, type Access, type Board, type CanvasBoard, type Change, type Placement, type Target } from './rooms'
import { NotePaper } from './CreativeNote'
import { BoardPhoto } from './BoardImages'
import type { Dialog } from './RoomDialogs'
import { bounds, coordinate, freeSpace, objects, type Rect } from './geometry'
import { useCanvasView } from './useCanvasView'

export interface BoardProps {
  board: Board
  access: Access
  current: CanvasBoard
  presenting: boolean
  busy: boolean
  open: (dialog: Dialog) => void
  save: (change: Change) => Promise<void>
}

interface Drag {
  key: string
  pointer: number
  startX: number
  startY: number
  origin: Placement
  target: Target
  resize: boolean
  result?: Placement
}

function placement(drag: Pick<Drag, 'origin' | 'target' | 'resize'>, dx: number, dy: number): Placement {
  const { x, y, width } = drag.origin
  if (!drag.resize) return { x: coordinate(x + dx), y: coordinate(y + dy), width }
  const image = 'imageId' in drag.target
  const w = Math.max(image ? 100 : 280, Math.min(image ? 1800 : 1600, Math.round(width + dx)))
  return { x, y, width: w }
}

export function BoardCanvas({ board, access, current, presenting, list, busy, open, save }: BoardProps & { list: boolean }) {
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<{ key: string; box: Placement }>()
  const [heights, setHeights] = useState<number[]>([])
  const mayPost = !presenting && (board.host || !board.locked)
  const host = board.host && !presenting
  const editable = host && !list
  const boardId = current.id
  const rects = objects(current, heights)
  const items = [...rects.sections, ...rects.images]
  const area = bounds(items)
  const camera = useCanvasView(area, list)
  const { x, y, scale } = camera.view

  useLayoutEffect(() => {
    if (list) return
    const sections = Array.from(stage.current!.querySelectorAll<HTMLElement>('[data-section]'))
    const measure = () => setHeights(sections.map(el => el.offsetHeight))
    measure()
    const observer = new ResizeObserver(measure)
    sections.forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [list, current.sections.length])

  // A new item should be in view even if the host had panned away from the board.
  useLayoutEffect(() => { camera.fit() }, [current.images.length, current.sections.length, list])

  function dragStart(e: PointerEvent, key: string, target: Target, rect: Rect, resize: boolean) {
    if (busy || drag.current || e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { key, target, resize, origin: rect, pointer: e.pointerId, startX: e.clientX, startY: e.clientY }
  }

  function dragMove(e: PointerEvent) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    const dx = e.clientX - d.startX, dy = e.clientY - d.startY
    if (!d.result && Math.hypot(dx, dy) < 3) return
    if (!d.result) camera.freeze()
    d.result = placement(d, dx / scale, dy / scale)
    setPreview({ key: d.key, box: d.result })
  }

  async function dragEnd(e: PointerEvent, cancel = false) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    drag.current = null
    if (!cancel && d.result) await save({ action: 'position', boardId, ...d.target, ...d.result })
    setPreview(undefined)
  }

  function handles(key: string, target: Target, rect: Rect, resize = false) {
    const name = 'section' in target ? 'section ' + (target.section + 1) : 'image'
    const label = (resize ? 'Resize ' : 'Move ') + name
    return <button type="button" className={resize ? 'resize-handle' : 'move-handle'}
      title={label + ' · drag or use arrow keys'} aria-label={label} disabled={busy}
      onPointerDown={e => dragStart(e, key, target, rect, resize)}
      onPointerMove={dragMove} onPointerUp={e => dragEnd(e)} onLostPointerCapture={e => dragEnd(e, true)} onPointerCancel={e => dragEnd(e, true)}
      onKeyDown={e => {
        if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key) || busy) return
        e.preventDefault()
        const delta = (e.shiftKey ? 64 : 16) * (['ArrowUp','ArrowLeft'].includes(e.key) ? -1 : 1)
        const horizontal = resize || e.key === 'ArrowLeft' || e.key === 'ArrowRight'
        camera.freeze()
        const box = placement({ origin: rect, target, resize },
          horizontal ? delta : 0, horizontal ? 0 : delta)
        void save({ action: 'position', boardId, ...target, ...box })
      }}>
      {resize ? <ArrowDownRight size={17} /> : 'section' in target ? <GripVertical size={20}/> : <Move size={17} />}
    </button>
  }

  function position(key: string, rect: Rect) {
    if (list) return undefined
    const dragging = preview?.key === key
    const box = dragging ? preview.box : rect
    return { left: box.x, top: box.y, width: box.width, zIndex: dragging ? 4 : undefined }
  }

  function next(width: number) {
    const center = list ? { x: area.x + area.width / 2, y: area.y + area.height / 2 } : camera.center
    return freeSpace(items, center, width)
  }
  function addImage(file?: File) {
    open({ type: 'addImage', file, placement: next(420) })
  }

  const dot = scale * 24 * (scale < .25 ? 4 : scale < .55 ? 2 : 1)
  return <>
    <div className={list ? 'board-list' : 'board-frame'} ref={camera.frame}
      data-surface={list ? 'list' : 'canvas'} data-canvas={list ? undefined : true}
      style={list ? undefined : { backgroundSize: dot + 'px ' + dot + 'px', backgroundPosition: x + 'px ' + y + 'px' }}
      {...(list ? {} : camera.gestures)}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault()
        if (host && !busy && e.dataTransfer.files.length) addImage(e.dataTransfer.files[0])
      }}>
      <div ref={stage} className={list ? 'list-contents' : 'world'}
        style={list ? undefined : { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }}>
        {current.sections.map(({ title }, i) => {
          const notes = board.notes.filter(n => n.boardId === boardId && n.section === i)
          const key = 'section-' + i
          const rect = rects.sections[i]
          return <section key={key} className={'column ' + colors[i % colors.length] + (rect.width >= 900 ? ' wide-section' : '')} data-section={i} style={position(key, rect)}>
            <div className="column-label">
              {editable && handles(key, { section: i }, rect)}
              <StickyNote size={24} className="section-sticker" />
              <h2>{title}</h2><span className="counter">{notes.length}</span>
              {host && <button className="icon-button rename" aria-label={'Rename section ' + (i + 1)}
                onClick={() => open({ type: 'renameSection', section: i })}><Pencil size={16} /></button>}
            </div>
            {mayPost && <button className="add-note" onClick={() => open({ type: 'write', section: i })}><Plus size={19} />Add note</button>}
            {!notes.length && <p className="empty">{mayPost ? 'Be the first to add a note!' : 'No notes yet'}</p>}
            <div className="notes">
              {notes.map(note => <button key={note.id} className={'sticky ' + note.color} onClick={() => open({ type: 'read', note })}>
                <NotePaper note={note} presenting={presenting} />
              </button>)}
            </div>
            {editable && handles(key, { section: i }, rect, true)}
          </section>
        })}
        {current.images.map((image, i) => {
          const rect = rects.images[i]
          const target = { imageId: image.id }
          return <figure key={image.id} className="picture" style={{ ...position(image.id, rect), aspectRatio: image.ratio }}>
            <BoardPhoto access={access} boardId={boardId} image={image} />
            <button className="open-image" aria-label="Open image" title={image.alt}
              onClick={() => open({ type: 'photo', imageId: image.id })}><Expand size={18} /></button>
            {editable && handles(image.id, target, rect)}
            {editable && handles(image.id, target, rect, true)}
          </figure>
        })}
      </div>
    </div>
    <div className="tools">
      {!list && <div className="zoom-tools">
        <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => camera.zoom(-.2)} disabled={scale <= camera.limit}><Minus size={19}/></button>
        <button className="zoom-percent" title="Reset zoom" aria-label="Reset zoom" onClick={() => camera.zoom(0)}>{Math.round(scale * 100) || '<1'}%</button>
        <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => camera.zoom(.2)} disabled={scale >= 4}><Plus size={19}/></button>
        <span className="rule" />
        <button className="icon-button" aria-label="Fit board to screen" title="Fit board to screen" aria-pressed={camera.auto} onClick={camera.fit}><Maximize size={18}/></button>
      </div>}
      {host && <div className="host-tools">
        <button title={current.theme === 'voyage' ? 'Sailing retro uses five landmarks' : 'Add section'}
          aria-label="Add section" disabled={current.theme === 'voyage' || current.sections.length >= 8}
          onClick={() => open({ type: 'addSection', placement: next(432) })}><PanelsTopLeft /><span>Section</span></button>
        <button title="Add image" aria-label="Add image" onClick={() => addImage()}><ImagePlus /><span>Image</span></button>
        <button title="Arrange sections" aria-label="Arrange sections" onClick={() => open({ type: 'layout' })}><LayoutGrid /><span>Layout</span></button>
      </div>}
      {mayPost && <button className="button primary quick-add" aria-label="New note" onClick={() => open({ type: 'write', section: 0 })}><Plus size={21}/><span>New note</span></button>}
    </div>
  </>
}
