// Passwords and sessions. Passwords are never stored: only a salted PBKDF2 hash that cannot be turned back.
import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { toUser } from './db.js'

const pbkdf2 = promisify(crypto.pbkdf2)
const ROUNDS = 600_000
const OLD_ROUNDS = 150_000 // hashes made by version 1.0 have no "rounds$" in front
export const IDLE_MS = 30 * 60 * 1000 // sign out after 30 minutes without activity
const REMEMBER_MS = 30 * 24 * 3600 * 1000

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const hash = await pbkdf2(password, salt, ROUNDS, 32, 'sha256')
  return { salt: salt.toString('hex'), hash: `${ROUNDS}$${hash.toString('hex')}` }
}

const NOBODY = { salt: '00'.repeat(16), hash: `${ROUNDS}$${'00'.repeat(32)}` }

/** Checks a password. Without a user it does the same work and fails, so the reply time does not tell which usernames exist. */
export async function verifyPassword(password, user) {
  const { salt, hash } = user || NOBODY
  const [rounds, hex] = hash.includes('$') ? hash.split('$') : [OLD_ROUNDS, hash]
  const expected = Buffer.from(hex, 'hex')
  const got = await pbkdf2(password, Buffer.from(salt, 'hex'), Number(rounds), 32, 'sha256')
  return expected.length === got.length && crypto.timingSafeEqual(got, expected) && !!user
}

export const needsNewHash = (user) => !user.hash.startsWith(`${ROUNDS}$`)

/** Sessions are stored hashed, so a copied database file cannot be used to sign in. */
const digest = (token) => crypto.createHash('sha256').update(token).digest('hex')

export function createSession(db, userId, remember) {
  const token = crypto.randomBytes(32).toString('hex')
  db.prepare('INSERT INTO sessions (token, user_id, remember, expires_at) VALUES (?, ?, ?, ?)').run(digest(token), userId, remember ? 1 : 0, Date.now() + (remember ? REMEMBER_MS : IDLE_MS))
  return token
}

/** Express middleware: reads the Bearer token, loads the user, slides the idle expiry. */
export function authenticate(db) {
  const find = db.prepare('SELECT s.token, s.remember, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
  const slide = db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?')
  const drop = db.prepare('DELETE FROM sessions WHERE token = ?')
  return (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '')
    const key = token && digest(token)
    const row = key && find.get(key)
    if (!row || row.expires_at < Date.now() || !row.active) {
      if (row) drop.run(key)
      return res.status(401).json({ error: 'Please sign in again' })
    }
    if (!row.remember) slide.run(Date.now() + IDLE_MS, key)
    req.session = key
    req.user = toUser(row)
    next()
  }
}

export const ownerOnly = (req, res, next) => (req.user?.role === 'owner' ? next() : res.status(403).json({ error: 'Only the owner can do this' }))
