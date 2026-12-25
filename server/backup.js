// The backup file, and automatic backups: the same file written to a folder on a schedule.
import fs from 'node:fs'
import path from 'node:path'
import { getSetting, logActivity, setSetting } from './db.js'

export const APP = 'beetroot-dealer-offline'
export const TABLES = ['users', 'settings', 'bank_accounts', 'parties', 'trades', 'trade_payments', 'trade_photos', 'expenses', 'stock_entries', 'capital', 'activity']
/** Days between automatic backups. */
export const SCHEDULES = { off: 0, daily: 1, weekly: 7, '2weeks': 14, '4weeks': 28 }
const PREFIX = 'beetroot-auto-backup-'
const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000

/** Everything in the database as one object. */
export function buildBackup(db) {
  const out = { app: APP, version: 2, format: 'sqlite', exportedAt: new Date().toISOString() }
  for (const t of TABLES) out[t] = db.prepare(`SELECT * FROM ${t}`).all()
  return out
}

/** Used until the owner chooses a folder: "backups" next to the database file. */
const defaultFolder = (dbFile) => (dbFile && dbFile !== ':memory:' ? path.join(path.dirname(path.resolve(dbFile)), 'backups') : '')

export function backupStatus(db, dbFile) {
  const c = getSetting(db, 'autoBackup', {})
  const last = getSetting(db, 'autoBackupLast', {})
  const every = c.every in SCHEDULES ? c.every : 'off'
  return { every, folder: c.folder || defaultFolder(dbFile), keep: c.keep || 10, last, nextAt: every === 'off' ? null : (last.at || 0) + SCHEDULES[every] * DAY }
}

/** Makes the folder if needed and tries to write in it. */
export function checkFolder(folder) {
  if (!folder || !path.isAbsolute(folder)) throw new Error('Enter the full folder path, for example E:\\BeetrootBackup')
  try {
    fs.mkdirSync(folder, { recursive: true })
    const probe = path.join(folder, `.beetroot-write-test-${process.pid}`)
    fs.writeFileSync(probe, 'ok')
    fs.rmSync(probe)
  } catch {
    throw new Error(`Cannot save files in ${folder}. Check that the drive is connected.`)
  }
}

const stamp = (d) => {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** Writes one backup now and removes the oldest automatic backups beyond "keep". */
export function runBackup(db, dbFile, username = 'automatic') {
  const { folder, keep, last } = backupStatus(db, dbFile)
  const at = Date.now()
  try {
    checkFolder(folder)
    const file = path.join(folder, `${PREFIX}${stamp(new Date(at))}.json`)
    // Written under another name first, so that a pulled-out pen drive never leaves half a backup.
    fs.writeFileSync(`${file}.part`, JSON.stringify(buildBackup(db)), { mode: 0o600 })
    fs.renameSync(`${file}.part`, file)
    // Only files this function made are ever removed.
    const mine = fs.readdirSync(folder).filter((f) => f.startsWith(PREFIX) && f.endsWith('.json')).sort().reverse()
    for (const f of mine.slice(keep)) fs.rmSync(path.join(folder, f), { force: true })
    setSetting(db, 'autoBackupLast', { at, file })
    setSetting(db, 'lastBackup', at)
    logActivity(db, username, `Saved a backup to ${folder}`)
  } catch (e) {
    // Keep the time of the last good backup and show the owner what went wrong.
    setSetting(db, 'autoBackupLast', { ...last, error: e.message, errorAt: at })
    throw e
  }
}

/** Saves a backup if one is due. After a failure it waits an hour before the next try. */
export function backupIfDue(db, dbFile, now = Date.now()) {
  const { nextAt, last } = backupStatus(db, dbFile)
  if (nextAt === null || nextAt > now || (last.errorAt && now - last.errorAt < HOUR)) return false
  runBackup(db, dbFile)
  return true
}

/** Checks soon after the start, then every 15 minutes while the app is open. */
export function startAutoBackup(db, dbFile) {
  const tick = () => {
    try {
      if (backupIfDue(db, dbFile)) console.log('  Automatic backup saved')
    } catch (e) {
      console.error(`  Automatic backup failed: ${e.message}`)
    }
  }
  setTimeout(tick, 5000)
  setInterval(tick, 15 * 60 * 1000)
}
