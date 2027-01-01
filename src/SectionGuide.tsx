import { GripVertical } from 'lucide-react'
import { colors, type GuideLabel } from './rooms'
import type { Point } from './geometry'
import type { useCanvasView } from './useCanvasView'
import { useFreeDrag } from './useFreeDrag'

export function SectionGuide({ label, index, camera, host, busy, move, edit, read }: {
  label: GuideLabel; index: number; camera: ReturnType<typeof useCanvasView>
  host: boolean; busy: boolean; move: (p: Point) => Promise<void>; edit: () => void
  read?: () => void
}) {
  const { pos, dragging, handlers } = useFreeDrag(label, camera, host && !busy, move, edit)
  const [title, ...subtitle] = label.title.split(' · ')
  const content = <span className="guide-caption" dir="auto">
    {title}{subtitle.length > 0 && <small>{subtitle.join(' · ')}</small>}
  </span>

  return <h2 className={'free-guide ' + colors[index % colors.length] + (dragging ? ' dragging' : '')}
    style={{ left: pos.x, top: pos.y }}>
    {host
      ? <button type="button" aria-label={'Move or edit heading ' + (index + 1)}
          title="Drag or use arrow keys to move · Tap to edit sections" disabled={busy} {...handlers}>
          <GripVertical size={20} />{content}
        </button>
      : read ? <button className="read-guide" type="button" aria-label={label.title} onClick={read}>{content}</button> : content}
  </h2>
}
