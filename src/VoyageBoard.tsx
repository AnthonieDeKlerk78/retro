import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Map, Minus, Plus } from 'lucide-react'
import { BoardPhoto } from './BoardImages'
import type { BoardProps } from './BoardCanvas'
import { NotePaper } from './CreativeNote'
import { PinPanel, nextSpace } from './FixedBoard'
import { landmarks } from './voyage'
import { useCanvasView } from './useCanvasView'
import type { Note } from './rooms'
import './voyage.css'

// Keep a small group of notes on the illustration, even on a very busy board.
function MapNotes({ notes, open }: { notes: Note[]; open: BoardProps['open'] }) {
  const [page, setPage] = useState(0)
  const pages = Math.ceil(notes.length / 6)
  const index = Math.min(page, pages - 1)
  const end = notes.length - index * 6
  return <div className="sail-spread">
    {notes.slice(Math.max(0, end - 6), end).reverse().map(note =>
      <button key={note.id} data-note-id={note.id} className={'sticky ' + note.color}
        onClick={() => open({ type: 'read', note })}><NotePaper note={note} /></button>)}
    {pages > 1 && <div className="sail-pages">
      <button aria-label="Newer notes" disabled={index === 0} onClick={() => setPage(index - 1)}><ChevronLeft /></button>
      <span>{index + 1} / {pages}</span>
      <button aria-label="Older notes" disabled={index === pages - 1} onClick={() => setPage(index + 1)}><ChevronRight /></button>
    </div>}
  </div>
}

function Landmark({ index, selected, choose, board, current, presenting, open, phone }: BoardProps & {
  index: number; selected: boolean; choose: () => void
}) {
  const { name } = landmarks[index]
  const title = current.sections[index].title
  const question = title.startsWith(name + ' · ') ? title.slice(name.length + 3) : title
  const notes = board.notes.filter(n => n.boardId === current.id && n.section === index)
  const latest = notes.at(-1)
  const spread = phone && selected
  const mayPost = !phone && !presenting && (board.host || !board.locked)
  const count = notes.length + (notes.length === 1 ? ' note' : ' notes')
  return <section data-section={index} aria-label={name}
    className={'landmark spot-' + name.toLowerCase() + (selected ? ' selected' : '')}>
    <button className="sail-object" tabIndex={-1} onClick={choose} title={question}
      aria-label={'View ' + name + ' notes'} />
    <div className="sail-label">
      <button className="sail-question" onClick={choose} aria-pressed={selected}
        aria-label={name + ' · ' + question + ' · ' + count}>
        <strong>{name}{latest && <span>{notes.length}</span>}</strong>
        <span>{question}</span>
      </button>
      {mayPost && <button className="sail-add" aria-label={'Add note to ' + name} title={'Add note to ' + name}
        onClick={() => open({ type: 'write', section: index })}><Plus size={22}/></button>}
    </div>
    {latest && spread && <MapNotes key={notes.findLast(n => n.mine)?.id} notes={notes} open={open} />}
    {latest && !spread && <div className="sail-deck">
      {notes.slice(-3, -1).map(note => <span className={'under-sheet ' + note.color} key={note.id}/>)}
      <button className={'sticky ' + latest.color} onClick={() => open({ type: 'read', note: latest })}>
        <NotePaper note={latest} presenting={presenting}/>
      </button>
      {notes.length > 1 && <button className="deck-count" onClick={choose} aria-label={'Show all ' + name + ' notes'}>
        View all {notes.length}
      </button>}
    </div>}
  </section>
}

function Photos({ current, access, open, phone }: BoardProps) {
  if (!current.images.length) return null
  return <div className={phone ? 'sail-snapshots' : 'photo-row voyage-photos'}>
    {current.images.map(image => <div className="fixed-photo" key={image.id}>
      <BoardPhoto access={access} boardId={current.id} image={image}/>
      <button aria-label={'Open image ' + image.alt} title={image.alt}
        onClick={() => open({ type: 'photo', imageId: image.id })}/>
    </div>)}
  </div>
}

const scene = { x: 0, y: 0, width: 1600, height: 900 }

function constrain(offset: number, space: number) {
  return space > 0 ? space / 2 : Math.max(space, Math.min(0, offset))
}

function PhoneVoyage(props: BoardProps) {
  const { current, board, open } = props
  const previous = useRef(board.notes)
  const [selected, setSelected] = useState<number>()
  const camera = useCanvasView(scene, false, () => setSelected(undefined), scene)
  const { x, y, scale } = camera.view

  // Never pan past the edge of the illustration.
  useLayoutEffect(() => {
    const frame = camera.frame.current
    if (camera.auto || !frame) return
    const dx = constrain(x, frame.clientWidth - scene.width * scale) - x
    const dy = constrain(y, frame.clientHeight - scene.height * scale) - y
    if (Math.abs(dx) > .01 || Math.abs(dy) > .01) camera.panBy(dx, dy)
  }, [x, y, scale])

  function choose(index: number) {
    setSelected(index)
    const area = camera.frame.current?.querySelector<HTMLElement>('[data-section="' + index + '"]')
    if (!area) return
    camera.reveal({ x: area.offsetLeft + area.offsetWidth / 2 - 170, y: area.offsetTop,
      width: 340, height: area.offsetHeight })
  }

  // Follow the guest's own post if they changed the destination in the editor.
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = board.notes
    const latest = board.notes.findLast(n => n.mine && n.boardId === current.id)
    if (latest && !old.some(n => n.id === latest.id)) choose(latest.section)
  }, [board.notes, current.id])

  return <>
    <div className="board-frame voyage-stage phone-voyage" data-surface="fixed" ref={camera.frame} {...camera.gestures}>
      <div className="world" style={{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' }}>
        <div className="sail-map" data-pointer-map="" style={{ width: scene.width, height: scene.height }}>
          {landmarks.map(({ name }, index) => <Landmark key={name} {...props} index={index}
            selected={selected === index} choose={() => choose(index)} />)}
          <Photos {...props} />
        </div>
      </div>
    </div>
    {!board.locked && <button className="phone-add" aria-label="New note"
      onClick={() => open({ type: 'write', section: selected ?? 2 })}><Plus size={28}/></button>}
  </>
}

export function VoyageBoard(props: BoardProps) {
  return props.phone ? <PhoneVoyage {...props} /> : <StandardVoyage {...props} />
}

function StandardVoyage(props: BoardProps) {
  const { current, board, open, presenting, busy } = props
  const stage = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const previous = useRef(board.notes)
  const [compact, setCompact] = useState(false)
  const [selected, setSelected] = useState<number>()
  const [mapZoom, setMapZoom] = useState(1)
  const [noteZoom, setNoteZoom] = useState(1)
  const focused = selected ?? (compact ? 2 : undefined)
  const host = board.host && !presenting
  const mayPost = !presenting && (board.host || !board.locked)
  const zoom = focused === undefined ? mapZoom : noteZoom
  const min = focused === undefined ? 1 : .6
  const max = focused === undefined ? 2.4 : 1.8

  useLayoutEffect(() => {
    const el = stage.current!
    function resize() {
      const narrow = el.clientWidth < 750 || el.clientWidth < el.clientHeight * 1.24
      setCompact(narrow)
      if (narrow) setMapZoom(1)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    return () => observer.disconnect()
  }, [])

  // Follow a change of destination inside the note editor only on the author's screen.
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = board.notes
    if (old === board.notes || focused === undefined) return
    const added = board.notes.find(n => n.mine && n.boardId === current.id && !old.some(o => o.id === n.id))
    if (!added) return
    setSelected(added.section)
    requestAnimationFrame(() => {
      stage.current?.querySelector('[data-note-id="' + added.id + '"]')?.scrollIntoView({ block: 'nearest' })
    })
  }, [board.notes, current.id, focused])

  function choose(index: number) {
    setMapZoom(1)
    setSelected(index)
  }

  function changeZoom(next: number) {
    const value = Math.round(next * 10) / 10
    if (focused !== undefined) return setNoteZoom(value)
    const el = viewport.current!
    const centerX = (el.scrollLeft + el.clientWidth / 2) / mapZoom
    const centerY = (el.scrollTop + el.clientHeight / 2) / mapZoom
    setMapZoom(value)
    requestAnimationFrame(() => el.scrollTo(centerX * value - el.clientWidth / 2, centerY * value - el.clientHeight / 2))
  }

  function addImage(file?: File) {
    open({ type: 'addImage', placement: nextSpace(current, 420), file })
  }

  return <>
    <div ref={stage} data-surface="fixed" className={'voyage-stage' + (compact ? ' compact' : '')}
      onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault()
        if (host && !busy && e.dataTransfer.files.length) addImage(e.dataTransfer.files[0])
      }}>
      <div className="sail-viewport" ref={viewport}>
        <div className="sail-sheet" style={{ width: mapZoom * 100 + '%', height: mapZoom * 100 + '%' }}>
          <div className="sail-map" data-pointer-map="">
            {landmarks.map(({ name }, index) => <Landmark key={name} {...props} index={index}
              selected={index === focused} choose={() => choose(index)} />)}
          </div>
        </div>
      </div>
      {focused !== undefined && <aside className="sail-focus" aria-label={landmarks[focused].name + ' feedback'}>
        <div className="sail-bar">
          <button aria-label="Previous area" onClick={() => choose((focused + 4) % 5)}><ChevronLeft size={19}/></button>
          {compact ? <span>Tap a landmark to switch areas</span> :
            <button onClick={() => setSelected(undefined)}><Map size={17}/>Full map</button>}
          <button aria-label="Next area" onClick={() => choose((focused + 1) % 5)}><ChevronRight size={19}/></button>
        </div>
        <PinPanel {...props} index={focused} key={focused} scale={noteZoom} />
      </aside>}
    </div>
    <Photos {...props} />
    <div className="tools voyage-tools">
      <div className="zoom-tools">
        <button className="icon-button" title="Zoom out" aria-label="Zoom out" disabled={zoom <= min}
          onClick={() => changeZoom(zoom - .2)}><Minus size={18}/></button>
        <button className="zoom-percent" title="Reset zoom" aria-label="Reset zoom" onClick={() => changeZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button className="icon-button" title="Zoom in" aria-label="Zoom in" disabled={zoom >= max}
          onClick={() => changeZoom(zoom + .2)}><Plus size={18}/></button>
      </div>
      {host && <div className="host-tools">
        <button title="Add image" aria-label="Add image" onClick={() => addImage()}><ImagePlus/><span>Image</span></button>
      </div>}
      {mayPost && <button className="button primary quick-add" aria-label="New note"
        onClick={() => open({ type: 'write', section: focused ?? 2 })}><Plus size={21}/><span>New note</span></button>}
    </div>
  </>
}
