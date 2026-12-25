// Beetroot Dealer server: Node.js + Express + SQLite. Serves the app and its API.
import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { exec } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { openDb } from './db.js'
import { createApp } from './app.js'
import { startAutoBackup } from './backup.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT) || 3200
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'beetroot-dealer.db')
const DIST = path.join(ROOT, 'dist')

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node.js 22.13 or newer is needed (this computer has ${process.versions.node}). Install the LTS version from https://nodejs.org`)
  process.exit(1)
}

const db = openDb(DB_FILE)
const app = createApp(db, { dbFile: DB_FILE })
startAutoBackup(db, DB_FILE)

if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST, { index: 'index.html', maxAge: '1h', setHeaders: (res, file) => file.endsWith('index.html') && res.setHeader('Cache-Control', 'no-cache') }))
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')))
} else {
  app.get('/', (_req, res) => res.send('The app is not built yet. Run "npm run build" first.'))
}

const server = app.listen(PORT, '0.0.0.0', (err) => {
  if (err) return // reported by the error handler below
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${PORT}`)
  console.log('')
  console.log('  Beetroot Dealer is running')
  console.log(`  On this computer:   http://localhost:${PORT}`)
  lan.forEach((u) => console.log(`  On phones (same Wi-Fi): ${u}`))
  console.log(`  Database file:      ${DB_FILE}`)
  console.log('  Keep this window open while using the app. Press Ctrl+C to stop.')
  console.log('')
  if (process.argv.includes('--open')) {
    const url = `http://localhost:${PORT}`
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`
    exec(cmd, () => {})
  }
})

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Beetroot Dealer may already be open: try http://localhost:${PORT}` : e)
  process.exit(1)
})

const close = () => {
  db.close()
  process.exit(0)
}
process.on('SIGINT', close)
process.on('SIGTERM', close)
