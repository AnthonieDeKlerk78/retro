import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/nunito'
import '@fontsource/patrick-hand/latin-400.css'
import './styles.css'
import './board.css'
import App from './App'

createRoot(document.getElementById('root')!).render(<App />)
