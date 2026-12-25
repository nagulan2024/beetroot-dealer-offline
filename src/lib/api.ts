// Talks to the Node.js server. The session token is kept in sessionStorage, or localStorage with "keep me signed in".
const KEY = 'beetroot-token'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const getToken = () => sessionStorage.getItem(KEY) || localStorage.getItem(KEY)
export function setToken(token: string | null, remember = false) {
  sessionStorage.removeItem(KEY)
  localStorage.removeItem(KEY)
  if (token) (remember ? localStorage : sessionStorage).setItem(KEY, token)
}

let onUnauthorized: () => void = () => {}
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn)

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken()
  let res: Response
  try {
    res = await fetch(`./api${path}`, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the Beetroot Dealer server. Make sure it is running on the main computer.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized()
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`)
  }
  return data as T
}
