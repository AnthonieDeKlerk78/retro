import { memo, useRef, useState, type PointerEvent } from 'react'
import { Check, Trash2, Undo2 } from 'lucide-react'
import './doodle.css'

const pens = [
  ['Navy', '#222239'], ['Red', '#d3274f'], ['Orange', '#f08b18'],
  ['Green', '#12835d'], ['Blue', '#2468d7'], ['Purple', '#7a40d7'],
] as const

// A stroke has one pen digit, one or more pairs of hex bytes, and a semicolon.
// Only numbers and our own palette are passed to SVG.
const limit = 1024
const format = /^([0-5]([0-9a-f]{4})+;)+$/

export const Doodle = memo(function Doodle({ value }: { value: string }) {
  if (!value || value.length > limit || !format.test(value)) return null
  return <svg className="doodle" viewBox="-8 -8 271 271" aria-hidden="true"
    fill="none" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round">
    {value.split(';').slice(0, -1).map((stroke, i) => {
      const coords = stroke.slice(1).match(/../g)!.map(byte => parseInt(byte, 16))
      const color = pens[Number(stroke[0])][1]
      return coords.length === 2
        ? <circle key={i} cx={coords[0]} cy={coords[1]} r={7} fill={color} />
        : <polyline key={i} points={coords.join(' ')} stroke={color} />
    })}
  </svg>
})

type Drawing = { id: number; prefix: string; line: string; x?: number; y?: number }
type PadProps = { value: string; onChange: (value: string) => void; onDone: () => void }

function coordinate(fraction: number) {
  return Math.max(0, Math.min(255, Math.round(fraction * 271 - 8)))
}

export function DoodlePad({ value, onChange, onDone }: PadProps) {
  const [pen, setPen] = useState(0)
  const drawing = useRef<Drawing | null>(null)
  const full = value.length + 6 > limit

  function draw(e: PointerEvent<HTMLDivElement>) {
    const d = drawing.current
    if (!d || d.id !== e.pointerId || d.prefix.length + d.line.length + 5 > limit) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = coordinate((e.clientX - rect.left) / rect.width)
    const y = coordinate((e.clientY - rect.top) / rect.height)
    // Avoid using up the small drawing budget on sub-brush jitter.
    if (d.x !== undefined && d.y !== undefined &&
        Math.hypot(x - d.x, y - d.y) < (e.type === 'pointerup' ? 4 : 8)) return
    d.x = x
    d.y = y
    d.line += (x * 256 + y).toString(16).padStart(4, '0')
    onChange(d.prefix + d.line + ';')
  }

  function start(e: PointerEvent<HTMLDivElement>) {
    if (drawing.current || !e.isPrimary || e.button !== 0 || full) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = { id: e.pointerId, prefix: value, line: String(pen) }
    draw(e)
  }

  function stop(e: PointerEvent<HTMLDivElement>) {
    if (drawing.current?.id !== e.pointerId) return
    if (e.type === 'pointerup') draw(e)
    drawing.current = null
  }

  return <div className="doodle-pad" role="group" aria-label="Draw a sticker">
    <div className="doodle-surface" role="img" aria-label="Draw your sticker" aria-disabled={full}
      onPointerDown={start} onPointerMove={draw} onPointerUp={stop}
      onPointerCancel={stop} onLostPointerCapture={stop}>
      {value ? <Doodle value={value}/> : <span>Draw here</span>}
    </div>
    <div className="doodle-tools">
      <div className="doodle-pens">
        {pens.map(([name, color], i) => <button key={name} type="button" aria-label={name + ' pen'}
          title={name + ' pen'} aria-pressed={i === pen} disabled={full} onClick={() => setPen(i)}>
          <span style={{ backgroundColor: color }}>{i === pen && <Check size={17} />}</span>
        </button>)}
      </div>
      <div className="doodle-actions">
        <button type="button" aria-label="Undo stroke" title="Undo stroke" disabled={!value}
          onClick={() => onChange(value.slice(0, value.lastIndexOf(';', value.length - 2) + 1))}>
          <Undo2 size={18}/>
        </button>
        <button type="button" aria-label="Clear drawing" title="Clear drawing" disabled={!value}
          onClick={() => onChange('')}><Trash2 size={17}/></button>
      </div>
      <button type="button" className="doodle-done" onClick={onDone}><Check size={16}/>Done</button>
    </div>
    {full && <span className="doodle-full" role="status">Sticker full. Undo a stroke to draw more.</span>}
  </div>
}
