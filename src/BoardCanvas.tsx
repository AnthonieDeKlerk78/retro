import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowDownRight, Expand, GripVertical, ImagePlus, LayoutGrid, Maximize, Minus, Move, PanelsTopLeft, Pencil, Plus, StickyNote, Tags } from 'lucide-react'
import { colors, type Access, type Board, type CanvasBoard, type Change, type Guides, type Placement, type Target } from './rooms'
import { NotePaper } from './CreativeNote'
import { BoardPhoto } from './BoardImages'
import type { Dialog } from './RoomDialogs'
import { bounds, coordinate, freeSpace, objects, type Point, type Rect } from './geometry'
import { useCanvasView } from './useCanvasView'
import { FreeNote, noteRect, stickySize } from './FreeNote'
import { SectionGuide } from './SectionGuide'
import { freshGuides, guideRect } from './guides'
import sticker from '/sticky.svg'
import './freeform.css'

export interface BoardProps {
  board: Board
  access: Access
  current: CanvasBoard
  presenting: boolean
  phone: boolean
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

export function BoardCanvas({ board, access, current, presenting, phone, list, busy, open, save }: BoardProps & { list: boolean }) {
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [preview, setPreview] = useState<{ key: string; box: Placement }>()
  const [heights, setHeights] = useState<number[]>([])
  const mayPost = !presenting && (board.host || !board.locked)
  const host = board.host && !presenting
  const editable = host && !list
  const boardId = current.id
  const free = current.mode === 'freeform'
  const notes = free ? board.notes.filter(n => n.boardId === boardId) : []
  const labels = free && current.guides?.visible ? current.guides.labels : []
  const guideAction = labels.length ? 'Hide sections' : 'Show sections'
  const background = free && current.images.find(image => image.id === current.backgroundId)
  const images = current.images.filter(image => list || image !== background)
  const rects = objects({ ...current, images }, heights)
  const items = [...rects.sections, ...rects.images, ...notes.map(noteRect), ...labels.map(guideRect)]
  const backdrop = free && !list && (background || current.theme !== 'blank')
  const backdropHeight = background ? 1600 / background.ratio : 900
  const scene = { x: -800, y: -backdropHeight / 2, width: 1600, height: backdropHeight }
  const start = { x: -320, y: -200, width: 640, height: 400 }
  const area = backdrop ? bounds([...items, scene]) : !items.length ? start
    : labels.length && !notes.length ? bounds([...items, start]) : bounds(items)
  const [spot, setSpot] = useState<Point>()
  const camera = useCanvasView(area, list, free && mayPost ? setSpot : undefined, phone && backdrop ? scene : undefined)
  const { x, y, scale } = camera.view
  useEffect(() => setSpot(undefined), [x, y, scale])
  useEffect(() => {
    if (!spot) return
    const timer = window.setTimeout(() => setSpot(undefined), 5000)
    return () => clearTimeout(timer)
  }, [spot])
  const latestMine = notes.findLast(note => note.mine)
  const previousId = useRef(latestMine?.id)
  useLayoutEffect(() => {
    if (!presenting && !list && latestMine && latestMine.id !== previousId.current) camera.reveal(noteRect(latestMine), phone)
    previousId.current = latestMine?.id
  }, [latestMine?.id])

  useLayoutEffect(() => {
    if (list || free) return
    const sections = Array.from(stage.current!.querySelectorAll<HTMLElement>('[data-section]'))
    const measure = () => setHeights(sections.map(el => el.offsetHeight))
    measure()
    const observer = new ResizeObserver(measure)
    sections.forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [list, free, current.sections.length])

  // A new item should be in view even if the host had panned away from the board.
  useLayoutEffect(() => { camera.fit() }, [current.images.length, current.sections.length, current.backgroundId, current.theme, list])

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
  function updateGuides(guides: Guides) {
    return save({ action: 'setTheme', boardId, mode: 'freeform', theme: current.theme,
      backgroundId: current.backgroundId, guides })
  }
  function toggleGuides() {
    const guides = current.guides ?? freshGuides(current.theme, current.sections.map(s => s.title))
    void updateGuides({ ...guides, visible: !guides.visible })
  }
  function writeHere(point: Point) {
    setSpot(undefined)
    open({ type: 'write', section: 0, point: {
      x: coordinate((point.x - x) / scale - stickySize.width / 2),
      y: coordinate((point.y - y) / scale - stickySize.height / 2),
    } })
  }

  const dot = scale * 24 * (scale < .25 ? 4 : scale < .55 ? 2 : 1)
  return <>
    <div className={list ? 'board-list' : 'board-frame'} ref={camera.frame}
      data-surface={list ? 'list' : 'canvas'} data-canvas={list ? undefined : true}
      style={list ? undefined : { backgroundSize: dot + 'px ' + dot + 'px', backgroundPosition: x + 'px ' + y + 'px' }}
      {...(list ? {} : camera.gestures)}
      onPointerDownCapture={e => {
        if (spot && !(e.target as Element).closest('.note-here')) setSpot(undefined)
      }}
      onDoubleClick={e => {
        if (!free || !mayPost || list || (e.target as Element).closest('button, figure')) return
        const frame = e.currentTarget.getBoundingClientRect()
        writeHere({ x: e.clientX - frame.left, y: e.clientY - frame.top })
      }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault()
        if (host && !busy && e.dataTransfer.files.length) addImage(e.dataTransfer.files[0])
      }}>
      {spot && mayPost && <div className="note-spot" style={{ left: spot.x, top: spot.y }}>
        {!phone && <button className="note-here" onClick={() => writeHere(spot)}
          style={{ top: spot.y < 65 ? 12 : -58, left: Math.max(-spot.x + 6, Math.min(-62, camera.frame.current!.clientWidth - spot.x - 130)) }}>
          <Plus size={17}/>Note here
        </button>}
      </div>}
      {!phone && !list && !presenting && labels.length > 0 && scale < .55 && !spot &&
        <button type="button" className="read-prompts" onClick={() => open({ type: 'prompts' })}>
          <Tags size={17}/>Read prompts
        </button>}
      {!phone && !spot && free && !notes.length && !backdrop && !images.length && !labels.length &&
        <div className="free-start">
          {presenting ? <>
            <img src={sticker} alt="" />
            <strong>{current.title === 'Board 1' ? board.title : current.title}</strong>
            <p>{board.locked ? 'Posting is paused' : 'Add the first sticky from your phone.'}</p>
          </> : mayPost ? <>
            <button className="button primary" onClick={() => open({ type: 'write', section: 0 })}>
              <StickyNote size={21}/>Add the first note
            </button>
            <p>{list ? 'Switch to Free-form to move notes around.' : 'Tap anywhere to place a sticky, then drag it to move.'}</p>
          </> : <p>No notes yet</p>}
        </div>}
      <div ref={stage} className={list ? 'list-contents' : 'world'} data-compact-guides={scale < .42 || undefined}
        style={list ? undefined : { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }}>
        {backdrop && <div className={'free-backdrop scene ' + (background ? 'photo' : current.theme)}
          style={{ left: scene.x, top: scene.y, width: scene.width, height: scene.height }}>
          {background && <>
            <BoardPhoto access={access} boardId={boardId} image={background}/>
            {host && <button className="icon-button" aria-label="Open background image" title={background.alt}
              onClick={() => open({ type: 'photo', imageId: background.id })}><Expand size={19}/></button>}
          </>}
        </div>}
        {list && labels.length > 0 && <ul className="guide-list" aria-label="Section prompts">
          {labels.map((label, i) => <li key={i} className={colors[i % colors.length]}>{label.title}</li>)}
        </ul>}
        {!list && labels.map((label, i) => <SectionGuide key={i} label={label} index={i}
          camera={camera} host={host} busy={busy} edit={() => open({ type: 'theme' })}
          read={phone ? () => open({ type: 'prompts' }) : undefined}
          move={p => updateGuides({ visible: true, labels: labels.map((l, j) => i === j ? { ...l, ...p } : l) })} />)}
        {notes.map(note => list
          ? <button key={note.id} className={'sticky ' + note.color} onClick={() => open({ type: 'read', note })}>
              <NotePaper note={note} />
            </button>
          : <FreeNote key={note.id} note={note} camera={camera} presenting={presenting}
              movable={!busy && mayPost && (host || note.mine)} read={() => open({ type: 'read', note })}
              move={p => save({ action: 'moveNote', id: note.id, ...p })} />)}
        {!free && current.sections.map(({ title }, i) => {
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
            {mayPost && !phone && <button className="add-note" onClick={() => open({ type: 'write', section: i })}><Plus size={19} />Add note</button>}
            {!notes.length && <p className="empty">{mayPost ? 'Be the first to add a note!' : 'No notes yet'}</p>}
            <div className="notes">
              {notes.map(note => <button key={note.id} className={'sticky ' + note.color} onClick={() => open({ type: 'read', note })}>
                <NotePaper note={note} presenting={presenting} />
              </button>)}
            </div>
            {editable && handles(key, { section: i }, rect, true)}
          </section>
        })}
        {images.map((image, i) => {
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
    {phone && mayPost && <button className="phone-add" aria-label={spot ? 'Note here' : 'New note'}
      style={spot ? {
        left: 'clamp(max(12px, env(safe-area-inset-left)), ' + (spot.x - 28) + 'px, calc(100% - 68px - env(safe-area-inset-right)))',
        top: spot.y < 86 ? spot.y + 14 : spot.y - 70,
      } : undefined}
      onClick={() => spot ? writeHere(spot) : open({ type: 'write', section: 0 })}>
      <Plus size={28}/>
    </button>}
    {!phone && <div className="tools">
      {!list && <div className="zoom-tools">
        <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => camera.zoom(-.2)} disabled={scale <= camera.limit}><Minus size={19}/></button>
        <button className="zoom-percent" title="Reset zoom" aria-label="Reset zoom" onClick={() => camera.zoom(0)}>{Math.round(scale * 100) || '<1'}%</button>
        <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => camera.zoom(.2)} disabled={scale >= 4}><Plus size={19}/></button>
        <span className="rule" />
        <button className="icon-button" aria-label="Fit board to screen" title="Fit board to screen" aria-pressed={camera.auto} onClick={camera.fit}><Maximize size={18}/></button>
      </div>}
      {(host || (board.host && free)) && <div className="host-tools">
        {free && <button className="toggle-guides" aria-label={guideAction} title={guideAction + ' for everyone'}
          aria-pressed={!!labels.length} disabled={busy} onClick={toggleGuides}>
          <Tags/><span>{guideAction}</span>
        </button>}
        {!free && <button title={current.theme === 'voyage' ? 'Sailing retro uses five landmarks' : 'Add section'}
          aria-label="Add section" disabled={current.theme === 'voyage' || current.sections.length >= 8}
          onClick={() => open({ type: 'addSection', placement: next(432) })}><PanelsTopLeft /><span>Section</span></button>}
        {host && <button title="Add image" aria-label="Add image" onClick={() => addImage()}><ImagePlus /><span>Image</span></button>}
        {!free && <button title="Arrange sections" aria-label="Arrange sections" onClick={() => open({ type: 'layout' })}><LayoutGrid /><span>Layout</span></button>}
      </div>}
      {mayPost && <button className="button primary quick-add" aria-label="New note" onClick={() => open({ type: 'write', section: 0 })}><Plus size={21}/><span>New note</span></button>}
    </div>}
  </>
}
