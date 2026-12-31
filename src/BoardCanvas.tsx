import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Maximize, Minus, Plus, StickyNote } from 'lucide-react'
import { colors, type Board, type Note } from './rooms'

interface Props {
  board: Board
  presenting: boolean
  onOpen: (section: number, note?: Note) => void
}

export function BoardCanvas({ board, presenting, onOpen }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [width, setWidth] = useState(window.innerWidth)
  const [height, setHeight] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [zoom, setZoom] = useState<number | 'fit'>(presenting ? 'fit' : 1)
  const stacked = width < 700 && !presenting
  const count = stacked ? 1 : board.sections.length
  const margin = stacked ? 14 : 28
  const space = width - margin * 2
  const gridWidth = stacked ? space : Math.min(Math.max(space, count * 310), count * 540)
  const fit = height ? Math.min(space / gridWidth, (viewportHeight - 96) / height, 1.5) : 1
  const scale = zoom === 'fit' ? Math.max(.01, fit) : zoom
  const mayPost = !presenting && (board.host || !board.locked)

  useLayoutEffect(() => {
    const area = frame.current!
    const grid = content.current!
    const measure = () => {
      setWidth(area.clientWidth)
      setViewportHeight(area.clientHeight)
      setHeight(grid.offsetHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [])

  function pan(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as Element).closest('button')) return
    const el = e.currentTarget
    drag.current = { x: el.scrollLeft + e.clientX, y: el.scrollTop + e.clientY }
    el.setPointerCapture(e.pointerId)
  }

  function zoomBy(delta: number) {
    setZoom(Math.min(2.5, Math.max(.1, Math.round((scale + delta) * 10) / 10)))
  }

  return <>
    <div ref={frame} className="board-frame" onPointerDown={pan} onLostPointerCapture={() => { drag.current = null }}
      onPointerMove={e => {
        if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY)
        }
      }}>
      <div className="board-sheet" style={{ width: gridWidth * scale + margin * 2, paddingInline: margin }}>
        <div className="zoom-box" style={{ width: gridWidth * scale, height: height * scale }}>
          <div className="columns" ref={content} style={{
            width: gridWidth, transform: 'scale(' + scale + ')', gridTemplateColumns: 'repeat(' + count + ', minmax(0,1fr))',
          }}>
            {board.sections.map((section, i) => {
              const notes = board.notes.filter(n => n.section === i)
              return <section key={i} className="column">
                <div className="column-label">
                  <StickyNote size={25} className={'section-sticker ' + colors[i % colors.length]} />
                  <h2>{section}</h2><span className="counter">{notes.length}</span>
                </div>
                {mayPost && <button className="add-note" onClick={() => onOpen(i)}><Plus size={19} />Add note</button>}
                {notes.length === 0 && <p className="empty">{mayPost ? 'Be the first to add a note!' : 'No notes yet'}</p>}
                <div className="notes">
                  {notes.map(note => <button key={note.id} className={'sticky ' + note.color} onClick={() => onOpen(i, note)}>
                    <span className="message" dir="auto">{note.message}</span>
                    <span className="author" dir="auto">{note.name}{note.mine && !presenting && <span> (you)</span>}</span>
                  </button>)}
                </div>
              </section>
            })}
          </div>
        </div>
      </div>
    </div>
    <div className="tools">
      <div className="zoom-tools">
        <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => zoomBy(-.2)} disabled={scale <= .1}><Minus size={19}/></button>
        <button className="zoom-percent" title="Reset zoom" aria-label="Reset zoom" onClick={() => setZoom(1)}>{Math.round(scale * 100)}%</button>
        <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => zoomBy(.2)} disabled={scale >= 2.5}><Plus size={19}/></button>
        <span className="rule" />
        <button className="icon-button" aria-label="Fit board to screen" title="Fit board to screen" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}><Maximize size={18}/></button>
      </div>
      {mayPost && <button className="button primary quick-add" aria-label="New note" onClick={() => onOpen(0)}><Plus size={21}/><span>New note</span></button>}
    </div>
  </>
}
