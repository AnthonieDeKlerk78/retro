import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Hash, Plus, UserRound } from 'lucide-react'
import { createRoom, joinRoom, type Entrance, type Layout, type Theme, type BoardMode } from './rooms'
import { SectionFields } from './BoardSetup'
import friends from '/friends.svg'

function Welcome() {
  return <div className="welcome">
    <h1>Little notes.<br />
      <span>Big ideas.
        <svg viewBox="0 0 364 25" fill="currentColor" aria-hidden="true" className="underline">
          <path d="M3 17C58 4 166-3 255 3C305 6 360 13 362 18C365 23 352 22 335 20C213 6 110 10 9 24Q-4 25 3 17Z" />
        </svg>
      </span>
      <svg className="rays" viewBox="0 0 55 55" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="6" aria-hidden="true">
        <path d="M7 26 10 6m11 26 17-19m-7 33 18-5" />
      </svg>
    </h1>
    <p>Decorate a sticky note and share your<br className="wide-break" /> ideas with the group.</p>
    <img alt="" width="555" height="244" src={friends} />
  </div>
}

function NameField({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  return <label className="field">
    Your name
    <span className="input-wrap"><UserRound />
      <input value={name} onChange={e => onChange(e.target.value)} maxLength={30} required autoComplete="off" placeholder="Name or nickname" />
    </span>
  </label>
}

export function Lobby({ creating, initialCode, enter, notice, resume }: {
  creating: boolean; initialCode: string; enter: (e: Entrance) => void; notice: string; resume?: string
}) {
  const [code, setCode] = useState(initialCode)
  const [name, setName] = useState('')
  const [title, setTitle] = useState('')
  const [sections, setSections] = useState(['What went well?', 'What could be better?', 'New ideas'])
  const [layout, setLayout] = useState<Layout>('columns')
  const [mode, setMode] = useState<BoardMode>('fixed')
  const [theme, setTheme] = useState<Theme>('meadow')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (!creating && code.length !== 6) return setError('Enter the 6-character code from your host.')
    if (!name.trim()) return setError('Enter a name or nickname.')
    if (creating && !title.trim()) return setError('Give your session a title.')
    if (creating && sections.some(section => !section.trim())) return setError('Name each section or remove the empty ones.')
    setError('')
    setBusy(true)
    try {
      const result = creating
        ? await createRoom(name.trim(), title.trim(), sections.map(s => s.trim()), layout, mode, theme)
        : await joinRoom(name.trim(), code)
      enter(result)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <main className={creating ? 'create-page' : 'landing'}>
    {!creating && <Welcome />}
    <section className={'panel form-panel ' + (creating ? 'create-panel' : 'join-panel')}>
      {creating && <a href="#" className="back"><ArrowLeft size={17} /> Back to join</a>}
      <h2>{creating ? 'Create a session' : 'Join a session'}</h2>
      {notice && <p className="info" role="status">{notice}</p>}
      <form onSubmit={submit}>
        {creating ? <label className="field">Session title
          <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Our class trip" maxLength={70} />
        </label> : <label className="field">Room code
          <span className="input-wrap"><Hash />
            <input className="code-input" value={code} required onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="Enter room code" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
          </span>
        </label>}
        <NameField name={name} onChange={setName} />
        {creating && <>
          <SectionFields {...{ sections, setSections, layout, setLayout, mode, setMode, theme, setTheme }} />
          <p className="form-hint">Share the code after you start. Sessions last up to 24 hours.</p>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="button primary wide" disabled={busy}>
          {busy ? (creating ? 'Starting…' : 'Joining…') : (creating ? 'Start session' : 'Join session')}<ArrowRight size={22} />
        </button>
      </form>
      {!creating && <>
        <div className="divider">or</div>
        <a className="button secondary wide" href="#create"><Plus size={22} />Create a session</a>
        {resume && <a href={'#room=' + resume} className="resume">Return to hosted room {resume}</a>}
      </>}
    </section>
  </main>
}
