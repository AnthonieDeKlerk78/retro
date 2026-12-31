import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { localPresence } from './server/localPresence.ts'
import { localRooms } from './server/localRooms.ts'

export default defineConfig(({ mode }) => {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_KEY: key } = loadEnv(mode, process.cwd())
  if (Boolean(url) !== Boolean(key)) throw new Error('Set both Supabase variables or neither.')
  if (key && !key.startsWith('sb_publishable_')) throw new Error('Only a Supabase publishable key can be used here.')
  return {
    base: './',
    plugins: [react(), !url && localRooms(), !url && localPresence()],
  }
})
