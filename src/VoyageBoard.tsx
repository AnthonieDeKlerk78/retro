import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Map, Minus, Plus } from 'lucide-react'
import { BoardPhoto } from './BoardImages'
import type { BoardProps } from './BoardCanvas'
import { NotePaper } from './CreativeNote'
import { PinPanel, nextSpace } from './FixedBoard'
import { landmarks } from './voyage'
import './voyage.css'

function Landmark({ index, selected, choose, board, current, presenting, open }: BoardProps & {
  index: number; selected: boolean; choose: () => void
}) {
  const { name } = landmarks[index]
  const title = current.sections[index].title
  const question = title.startsWith(name + ' · ') ? title.slice(name.length + 3) : title
  const notes = board.notes.filter(n => n.boardId === current.id && n.section === index)
  const latest = notes.at(-1)
  const mayPost = !presenting && (board.host || !board.locked)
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
    {latest && <div className="sail-deck">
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

export function VoyageBoard(props: BoardProps) {
  const { access, current, board, open, presenting, busy } = props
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
    {current.images.length > 0 && <div className="photo-row voyage-photos">
      {current.images.map(image => <div className="fixed-photo" key={image.id}>
        <BoardPhoto access={access} boardId={current.id} image={image}/>
        <button aria-label={'Open image ' + image.alt} title={image.alt}
          onClick={() => open({ type: 'photo', imageId: image.id })}/>
      </div>)}
    </div>}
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
