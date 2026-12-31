import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'

// One ephemeral PostgreSQL instance per local server, shared by all devices.
async function openRooms(root: string) {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  try {
    const dir = join(root, 'supabase', 'migrations')
    await db.exec('create role anon nologin')
    for (const file of (await readdir(dir)).sort()) {
      if (file.endsWith('.sql')) await db.exec(await readFile(join(dir, file), 'utf8'))
    }
    await db.exec('set role anon')
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}

function install(server: ViteDevServer | PreviewServer) {
  let database: ReturnType<typeof openRooms> | undefined
  server.httpServer?.once('close', () => {
    void database?.then(db => db.close(), () => {})
  })

  server.middlewares.use(async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/board') return next()
    function send(status: number, body: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'POST') return send(405, { message: 'Use POST.' })
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return send(415, { message: 'Expected JSON.' })
    }

    let input
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > 920_000) {
          req.resume()
          return send(413, { message: 'Request is too large.' })
        }
        chunks.push(chunk)
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return send(400, { message: 'Invalid JSON.' })
    }
    if (typeof input?.action !== 'string' || !input.payload ||
        typeof input.payload !== 'object' || Array.isArray(input.payload)) {
      return send(400, { message: 'Invalid request.' })
    }

    try {
      database ??= openRooms(server.config.root)
      const db = await database
      const { rows } = await db.query<{ result: unknown }>(
        'select public.board_request($1::text, $2::jsonb) as result',
        [input.action, JSON.stringify(input.payload)],
      )
      send(200, rows[0].result)
    } catch (error) {
      if (error instanceof Error && 'code' in error && ['P0001', 'P0002'].includes(String(error.code))) {
        return send(400, { code: error.code, message: error.message })
      }
      send(500, { message: 'The local board server is unavailable.' })
    }
  })
}

export function localRooms(): Plugin {
  return { name: 'local-rooms', apply: 'serve', configureServer: install, configurePreviewServer: install }
}
