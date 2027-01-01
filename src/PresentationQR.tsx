import { useState } from 'react'
import { EyeOff, QrCode } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { CanvasBoard } from './rooms'

export function inviteLink(code: string, focus?: CanvasBoard) {
  const themed = focus && focus.mode !== 'canvas' && !focus.backgroundId &&
    focus.theme !== 'blank' && focus.theme !== 'meadow'
  return location.origin + location.pathname + '#join=' + code + (themed ? '&theme=' + focus.theme : '')
}

export function PresentationQR({ code, focus }: { code: string; focus?: CanvasBoard }) {
  const [visible, setVisible] = useState(true)
  const localOnly = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const label = visible ? 'Hide QR code' : 'Show QR code'
  return <aside className={visible ? 'presentation-qr' : 'show-qr'} aria-label="Join the session">
    <div className="qr-card">
      {visible && <>
        <strong>Scan to join</strong>
        <QRCodeSVG value={inviteLink(code, focus)} level="M" marginSize={4} size={288}
          title="Scan to join the session" role="img" aria-label="Scan to join the session" />
        <b>{code}</b>
        {localOnly && <small>Local preview. Open the Wi-Fi address to share with phones.</small>}
      </>}
      <button type="button" className="text-button" aria-label={label} title={label} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={17} /> : <QrCode size={19} />}
        <span>{label}</span>
      </button>
    </div>
  </aside>
}
