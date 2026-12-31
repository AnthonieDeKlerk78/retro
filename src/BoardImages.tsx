import { useEffect, useRef, useState } from 'react'
import { ImagePlus, RefreshCw } from 'lucide-react'
import { getImage, noteId, type Access, type BoardImage } from './rooms'
import { Modal } from './ui'
import './images.css'

type Upload = { id: string; data: string; alt: string; ratio: number }
const jpeg = 'data:image/jpeg;base64,'
class ImageIssue extends Error {}

async function prepare(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new ImageIssue('Choose a JPEG, PNG or WebP image.')
  }
  const photo = await createImageBitmap(file)
  try {
    const ratio = photo.width / photo.height
    if (ratio < .1 || ratio > 10) throw new ImageIssue('Crop this image so the long side is at most ten times the short side.')

    // Send only the resampled pixels, without the original file or location metadata.
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new ImageIssue('Couldn’t prepare this image. Please try again.')
    for (const edge of [1600, 1200, 800, 560]) {
      const scale = Math.min(1, edge / Math.max(photo.width, photo.height))
      canvas.width = Math.round(photo.width * scale)
      canvas.height = Math.round(photo.height * scale)
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(photo, 0, 0, canvas.width, canvas.height)
      const encoded = canvas.toDataURL('image/jpeg', .86)
      if (!encoded.startsWith(jpeg)) throw new ImageIssue('This browser can’t save JPEG images.')
      const data = encoded.slice(jpeg.length)
      if (data && data.length <= 900000) return { id: noteId(), data, ratio }
    }
    throw new ImageIssue('Choose a smaller image and try again.')
  } finally {
    photo.close()
  }
}

interface UploadProps {
  file?: File
  busy: boolean
  error: string
  onAdd: (image: Upload) => void
  onClose: () => void
}

export function ImageUpload({ file, busy, error, onAdd, onClose }: UploadProps) {
  const picker = useRef<HTMLInputElement>(null)
  const [selected, setSelected] = useState(file)
  const [preview, setPreview] = useState<Omit<Upload, 'alt'>>()
  const [description, setDescription] = useState('')
  const [issue, setIssue] = useState('')
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!selected) return
    let active = true
    setPreview(undefined)
    setIssue('')
    prepare(selected).then(result => {
      if (active) setPreview(result)
    }).catch(err => {
      if (active) setIssue(err instanceof ImageIssue ? err.message : 'Couldn’t open this image. Try a different file.')
    })
    return () => { active = false }
  }, [selected])

  const preparing = selected && !preview && !issue
  return <Modal title="Add image" onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={e => {
      e.preventDefault()
      if (preview && !busy) onAdd({ ...preview, alt: description.trim() || 'Board image' })
    }}>
      <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp" aria-label="Image file"
        onChange={e => {
          const image = e.target.files?.[0]
          if (image) setSelected(image)
          e.target.value = ''
        }} />
      <button type="button" data-focus className={'image-picker' + (dragging ? ' dragging' : '')}
        disabled={busy} onClick={() => picker.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault()
          e.stopPropagation()
          setDragging(false)
          if (!busy && e.dataTransfer.files.length) setSelected(e.dataTransfer.files[0])
        }}>
        {preview ? <>
          <img src={jpeg + preview.data} alt="Image preview" draggable={false} />
          <span>Change image</span>
        </> : <>
          <ImagePlus size={36} />
          <span>{preparing ? 'Preparing image…' : 'Choose or drop an image'}</span>
          <small>JPEG, PNG or WebP</small>
        </>}
      </button>
      <label className="field">
        <span>Image description <small className="image-optional">(optional)</small></span>
        <input placeholder="What’s in the image?" maxLength={100} disabled={busy}
          value={description} onChange={e => setDescription(e.target.value)} />
      </label>
      {(issue || error) && <p className="error" role="alert">{issue || error}</p>}
      <button className="button primary wide" disabled={!preview || busy}>{busy ? 'Adding…' : 'Add image'}</button>
    </form>
  </Modal>
}

// Share in-flight reads between the canvas and the viewer. Only keep this room's
// images in memory, bounded by the number of images allowed in one session.
const photos = new Map<string, Promise<string>>()
let member = ''

export function clearBoardPhotos() {
  photos.clear()
  member = ''
}

function loadPhoto(access: Access, boardId: string, imageId: string) {
  if (member !== access.token) {
    member = access.token
    photos.clear()
  }
  const key = boardId + '/' + imageId
  const cached = photos.get(key)
  if (cached) return cached
  if (photos.size >= 20) photos.delete(photos.keys().next().value!)
  const request = getImage(access, boardId, imageId).then(({ data }) => jpeg + data)
  photos.set(key, request)
  request.catch(() => { if (photos.get(key) === request) photos.delete(key) })
  return request
}

export function BoardPhoto({ access: { code, token }, boardId, image }: {
  access: Access; boardId: string; image: BoardImage
}) {
  const [source, setSource] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setSource(undefined)
    loadPhoto({ code, token }, boardId, image.id)
      .then(url => { if (active) setSource(url) })
      .catch(() => { if (active) setSource('') })
    return () => { active = false }
  }, [code, token, boardId, image.id, attempt])

  if (source === undefined) return <span className="photo-status" role="status">Loading image…</span>
  if (!source) return <button type="button" className="photo-status" onPointerDown={e => e.stopPropagation()}
    onClick={e => { e.stopPropagation(); setAttempt(attempt + 1) }}><RefreshCw size={18} /> Retry image</button>
  return <img className="board-photo" src={source} alt={image.alt} draggable={false}
    onError={() => { photos.delete(boardId + '/' + image.id); setSource('') }} />
}
