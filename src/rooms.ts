export const colors = ['yellow', 'pink', 'blue', 'green', 'purple', 'orange'] as const
export type Color = (typeof colors)[number]
export type Layout = 'columns' | 'rows' | 'grid'
export const themes = ['meadow', 'ocean', 'cosmos', 'cork'] as const
export type Theme = (typeof themes)[number] | 'voyage' | 'blank'
export type BoardMode = 'fixed' | 'canvas' | 'freeform'
export type GuideLabel = { title: string; x: number; y: number }
export type Guides = { visible: boolean; labels: GuideLabel[] }
export type NoteStyle = {
  font: 'hand' | 'round' | 'mono' | 'serif'
  paper: 'plain' | 'lines' | 'dots' | 'grid'
  trim: 'tape' | 'pin' | 'none'
  sticker: string
  avatar?: number
  accent?: number
  ink?: number
  doodle?: string
}
export type Placement = { x: number; y: number; width: number }
export type BoardSection = Placement & { title: string; theme?: Theme | null }
export type BoardImage = Placement & { id: string; alt: string; ratio: number }

export interface CanvasBoard {
  id: string
  title: string
  sections: BoardSection[]
  guides?: Guides
  images: BoardImage[]
  mode: BoardMode
  theme: Theme
  cursorChannel: string
  backgroundId?: string | null
}

export interface Note {
  boardId: string
  id: string
  message: string
  section: number
  name: string
  color: Color
  mine: boolean
  style?: NoteStyle
  left?: number
  top?: number
  x?: number
  y?: number
}

export interface Board {
  code: string
  title: string
  boards: CanvasBoard[]
  focusBoardId: string
  focusVersion: number
  locked: boolean
  host: boolean
  name: string
  expiresAt: string
  memberCount: number
  notes: Note[]
  revision: number
}

export interface Access {
  code: string
  token: string
}

export interface Entrance extends Access {
  board: Board
}

export type Target = { section: number } | { imageId: string }
export type Change =
  | { action: 'newBoard'; id: string; title: string; sections: string[]; layout: Layout; mode?: BoardMode; theme?: Theme; guides?: Guides }
  | { action: 'moveNote'; id: string; x: number; y: number }
  | { action: 'place'; id: string; left: number; top: number }
  | { action: 'setTheme'; boardId: string; theme: Theme; mode: BoardMode; backgroundId?: string | null; guides?: Guides }
  | { action: 'sectionTheme'; boardId: string; section: number; theme: Theme | null }
  | { action: 'renameBoard'; boardId: string; title: string }
  | { action: 'focus'; boardId: string }
  | { action: 'layout'; boardId: string; layout: Layout }
  | ({ action: 'addSection'; boardId: string; title: string } & Placement)
  | { action: 'renameSection'; boardId: string; section: number; title: string }
  | ({ action: 'position'; boardId: string } & Target & Placement)
  | ({ action: 'addImage'; boardId: string; data: string } & BoardImage)
  | { action: 'removeImage'; boardId: string; imageId: string }
  | { action: 'add'; boardId: string; id: string; section?: number; x?: number; y?: number; color: Color; message: string; style?: NoteStyle }
  | { action: 'edit'; id: string; color: Color; message: string; style?: NoteStyle }
  | { action: 'remove'; id: string }
  | { action: 'lock'; locked: boolean }
  | { action: 'end' }

export class RoomError extends Error {
  expired: boolean
  constructor(message: string, expired = false) {
    super(message)
    this.expired = expired
  }
}

const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '')
const key = import.meta.env.VITE_SUPABASE_KEY

async function request<T>(action: string, payload: object): Promise<T> {
  try {
    const response = await fetch(url ? url + '/rest/v1/rpc/board_request' : '/api/board', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(url ? { apikey: key } : {}) },
      body: JSON.stringify({ action, payload: { ...payload, clientVersion: 2 } }),
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
      credentials: 'omit',
    })
    const result = await response.json()
    if (!response.ok) {
      if (result.code === 'P0001' || result.code === 'P0002') {
        throw new RoomError(result.message, result.code === 'P0002')
      }
      throw new RoomError('The board is unavailable right now. Please try again.')
    }
    return result
  } catch (error) {
    if (error instanceof RoomError) throw error
    throw new RoomError('Couldn’t reach the board. Check your connection and try again.')
  }
}

export const createRoom = (name: string, title: string, sections: string[], layout: Layout, mode?: BoardMode, theme?: Theme, guides?: Guides) =>
  request<Entrance>('create', { name, title, sections, layout, mode, theme, guides })
export const joinRoom = (name: string, code: string) => request<Entrance>('join', { name, code })
export const readRoom = (access: Access, revision?: number) =>
  request<Board | { unchanged: true }>('read', { ...access, revision })
export const getImage = (access: Access, boardId: string, imageId: string) =>
  request<{ data: string }>('image', { ...access, boardId, imageId })
export const changeRoom = (access: Access, { action, ...data }: Change) =>
  request<Board | { ended: true }>(action, { ...access, ...data })

export function noteId() {
  // randomUUID needs HTTPS, but a phone may be testing the local Wi-Fi preview.
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
