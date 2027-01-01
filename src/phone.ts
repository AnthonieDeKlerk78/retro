import { useSyncExternalStore } from 'react'

// Match the short side as well, so a phone stays in the same interface when rotated.
const phoneSize = window.matchMedia('(max-width: 700px), (max-height: 600px) and (max-width: 1100px)')
function subscribe(callback: () => void) {
  phoneSize.addEventListener('change', callback)
  return () => phoneSize.removeEventListener('change', callback)
}
export const usePhoneSize = () => useSyncExternalStore(subscribe, () => phoneSize.matches)

// Fullscreen needs the Join tap itself. The board also fills the available
// viewport in browsers without a fullscreen or orientation API.
export async function enterPhoneDisplay() {
  if (!phoneSize.matches || !navigator.maxTouchPoints || !document.fullscreenEnabled) return
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> }
    await orientation?.lock?.('landscape')
  } catch { /* Rotation by hand still works. */ }
}
