import { useFreeDrag } from './useFreeDrag'
import { GripHorizontal } from 'lucide-react'
import { NotePaper } from './CreativeNote'
import type { Point } from './geometry'
import type { Note } from './rooms'
import type { useCanvasView } from './useCanvasView'

// Match the size used to find open spaces in place_free_notes.
export function noteRect(note: Note) {
  return { x: note.x ?? 0, y: note.y ?? 0, width: 222, height: 186 }
}

export function FreeNote({ note, camera, movable, presenting, read, move }: {
  note: Note; camera: ReturnType<typeof useCanvasView>; movable: boolean; presenting: boolean
  read: () => void; move: (point: Point) => Promise<void>
}) {
  const rect = noteRect(note)
  const { pos, dragging, handlers } = useFreeDrag(rect, camera, movable, move, read)
  return <button className={'sticky free-sticky ' + note.color + (dragging ? ' dragging' : '')}
    style={{ left: pos.x, top: pos.y, width: rect.width, height: rect.height }}
    data-movable={movable} title={movable ? 'Drag to move · Tap to read · Arrow keys to nudge' : 'Read note'}
    {...handlers}>
    <NotePaper note={note} presenting={presenting} />
    {movable && <GripHorizontal className="free-grip" size={18} />}
  </button>
}
