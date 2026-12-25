// Protects the server itself: who may connect, how often a password can be tried, and safe browser headers.
// Passwords and sessions are in auth.js. Which login may do what is set on each route in app.js.
import net from 'node:net'
import os from 'node:os'

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

/** Tells the browser to run only this app's own files, and not to show the app inside other sites. */
export function safeHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store')
  next()
}

/** Refuses requests sent under a website's name, so a web page cannot trick the browser into reaching this app. */
export function knownHost(req, res, next) {
  let name = ''
  try {
    name = new URL(`http://${req.headers.host}`).hostname.replace(/^\[|\]$/g, '')
  } catch {
    // no usable Host header
  }
  const own = os.hostname().toLowerCase()
  if (name === 'localhost' || net.isIP(name) || name === own || name === `${own}.local`) return next()
  res.status(403).json({ error: 'Open the app with the address shown in Settings' })
}

/** True when the request comes from the computer the app runs on. */
export const isMainComputer = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)

/** Limits wrong passwords: after `max` tries the key is locked for `lockMs`. */
export function createLimiter({ max = 5, lockMs = 5 * 60_000, now = Date.now } = {}) {
  const tries = new Map()
  return {
    /** Call before checking a password. Counting first means many guesses at the same moment do not slip through. */
    take(key) {
      const t = now()
      if (tries.size > 1000) for (const [k, v] of tries) if (v.until < t) tries.delete(k)
      const cur = tries.get(key)
      if (!cur || cur.until < t) {
        tries.set(key, { n: 1, until: t + lockMs })
        return 0
      }
      if (cur.n >= max) return Math.ceil((cur.until - t) / 60_000)
      cur.n++
      cur.until = t + lockMs
      return 0
    },
    /** Call after a correct password. */
    clear: (key) => tries.delete(key),
  }
}
