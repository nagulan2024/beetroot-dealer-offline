import crypto from 'node:crypto'
import { toUser } from './db.js'

const ITER = 150_000
export const IDLE_MS = 30 * 60 * 1000 // sign out after 30 minutes without activity
const REMEMBER_MS = 30 * 24 * 3600 * 1000

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, Buffer.from(salt, 'hex'), ITER, 32, 'sha256').toString('hex')
  return { salt, hash }
}

export function verifyPassword(password, salt, hash) {
  const h = Buffer.from(hashPassword(password, salt).hash, 'hex')
  const expected = Buffer.from(hash, 'hex')
  return h.length === expected.length && crypto.timingSafeEqual(h, expected)
}

export function createSession(db, userId, remember) {
  const token = crypto.randomBytes(32).toString('hex')
  db.prepare('INSERT INTO sessions (token, user_id, remember, expires_at) VALUES (?, ?, ?, ?)').run(token, userId, remember ? 1 : 0, Date.now() + (remember ? REMEMBER_MS : IDLE_MS))
  return token
}

/** Express middleware: reads the Bearer token, loads the user, slides the idle expiry. */
export function authenticate(db) {
  const find = db.prepare('SELECT s.token, s.remember, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
  const slide = db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?')
  const drop = db.prepare('DELETE FROM sessions WHERE token = ?')
  return (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '')
    const row = token && find.get(token)
    if (!row || row.expires_at < Date.now() || !row.active) {
      if (row) drop.run(token)
      return res.status(401).json({ error: 'Please sign in again' })
    }
    if (!row.remember) slide.run(Date.now() + IDLE_MS, token)
    req.token = token
    req.user = toUser(row)
    next()
  }
}

export const ownerOnly = (req, res, next) => (req.user?.role === 'owner' ? next() : res.status(403).json({ error: 'Only the owner can do this' }))
