import { useEffect, useState } from 'react'
import { Header, Help } from './ui'
import { Lobby } from './Lobby'
import { Room } from './Room'
import { themes, type Entrance } from './rooms'

const prefix = 'stickies:'
const hostKey = prefix + 'host'
function saved(key: string) {
  try { return sessionStorage.getItem(key) ?? '' } catch { return '' }
}
function save(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch { /* Private browsing can block storage. The open room still works. */ }
}

export default function App() {
  const [hash, setHash] = useState(location.hash)
  const [notice, setNotice] = useState('')
  const [help, setHelp] = useState(false)
  const [current, setCurrent] = useState<Entrance>()
  const route = /^#(join|room)=([a-z0-9]{6})(?:&theme=([a-z]+))?$/i.exec(hash)
  const theme = [...themes, 'voyage'].find(t => t === route?.[3]) ?? 'meadow'
  const voyage = hash === '#voyage'
  const freeform = hash === '#freeform'
  const creating = voyage || freeform || hash === '#create'
  const code = route?.[2].toUpperCase() || ''
  const token = current?.code === code ? current.token : saved(prefix + code)

  useEffect(() => {
    function changed() {
      setHash(location.hash)
      setHelp(false)
      setNotice('')
    }
    addEventListener('hashchange', changed)
    return () => removeEventListener('hashchange', changed)
  }, [])

  function enter(result: Entrance) {
    setCurrent(result)
    save(prefix + result.code, result.token)
    if (result.board.host) save(hostKey, result.code)
    const next = '#room=' + result.code
    if (hash) history.replaceState(null, '', next)
    else history.pushState(null, '', next)
    setHash(next)
    setNotice('')
  }

  function exit(message: string, forget: boolean) {
    if (forget) {
      save(prefix + code, '')
      if (saved(hostKey) === code) save(hostKey, '')
    }
    history.replaceState(null, '', location.pathname)
    setHash('')
    setCurrent(undefined)
    setNotice(message)
  }

  if (route?.[1] === 'room' && token) {
    return <Room key={code} access={{ code, token }} initial={current?.code === code ? current.board : undefined} exit={exit} />
  }

  return <div className={creating ? 'home' : 'home scene ' + theme}>
    <Header onHelp={() => setHelp(true)} />
    <Lobby key={voyage || freeform ? hash : code} creating={creating} voyage={voyage} freeform={freeform} sailingInvite={theme === 'voyage'}
      initialCode={code} enter={enter} notice={notice} resume={saved(hostKey)} />
    {help && <Help onClose={() => setHelp(false)} />}
  </div>
}
