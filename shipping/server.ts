import express from 'express'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

const dev = process.argv.includes('--dev')
const localDemo = process.argv.includes('--demo')
if (dev && (process.env.NODE_ENV === 'production' || process.env.RAILWAY_ENVIRONMENT_ID))
  throw Error('Use npm start on a server.')
if (!dev) process.env.NODE_ENV = 'production'
if (localDemo) {
  if (!dev || process.env.DATABASE_URL) throw Error('Local demo requires --dev with DATABASE_URL unset.')
  process.env.DEMO_MODE = 'true'
  process.env.ADMIN_PASSWORD = process.env.DEMO_PASSWORD = 'ZainDemo2026!'
}
const { createApp } = await import('./app')
const { closeDB, db } = await import('./api/db')
const app = await createApp()
const server = createServer(app)
if (dev) {
  const { createServer: vite } = await import('vite')
  const frontend = await vite({server:{middlewareMode:true, hmr:{server}},appType:'spa'})
  app.use(frontend.middlewares)
} else {
  app.use('/assets',express.static(resolve('dist/assets'), { immutable:true, maxAge:'1y' }))
  app.get(['/', '/track', '/track/:code'], (_req, res) => {
    res.setHeader('Cache-Control','no-store')
    res.sendFile(resolve('dist/index.html'))
  })
}
const port = Number(process.env.PORT || (dev ? 3000 : 8080))
server.listen(port, dev ? '127.0.0.1' : '0.0.0.0', () => {
  console.log('ZainShip listening on port', port, localDemo ? '(ephemeral local demo)' : '')
})
// Display queries enforce expiry even when the scheduled cleanup has not run yet.
const cleanup = setInterval(async () => {
  try {
    await db.query("DELETE FROM locations WHERE updated_at < now() - interval '15 minutes'")
    await db.query('DELETE FROM sessions WHERE expires_at <= now()')
  } catch { console.error('Expired data cleanup failed') }
}, 5 * 60_000)
cleanup.unref()
for (const signal of ['SIGTERM','SIGINT']) {
  process.once(signal, () => {
    clearInterval(cleanup)
    server.close(async () => { await closeDB(); process.exit(0) })
    setTimeout(()=>process.exit(1), 15_000).unref()
  })
}
