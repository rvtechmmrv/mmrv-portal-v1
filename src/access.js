import { createRemoteJWKSet, jwtVerify } from 'jose'

const utf8 = new TextEncoder()
export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
export const deny = () => {
  throw new HttpError(403, 'This link does not have access.')
}
export const missing = () => {
  throw new HttpError(404, 'Not found.')
}
export const invalid = (message = 'Check the details and try again.') => {
  throw new HttpError(400, message)
}
export const json = (value, status = 200) => Response.json(value, { status })
export const encode = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
export const digest = async (input) => encode(await crypto.subtle.digest('SHA-256', utf8.encode(input)))
export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))

export async function sign(key, data) {
  if (!/^[a-zA-Z0-9_-]{43,}$/.test(key)) throw new Error('Signing key unavailable')
  const hmac = await crypto.subtle.importKey('raw', utf8.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  return encode(await crypto.subtle.sign('HMAC', hmac, utf8.encode(data)))
}
export const magic = (key, id, nonce) => sign(key, 'garage/' + id + '/' + nonce)
export const equal = (a, b) =>
  a.length === b.length && crypto.subtle.timingSafeEqual(utf8.encode(a), utf8.encode(b))

export async function guest(request, env) {
  const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization'))?.[1]
  if (!token) deny()
  const row = await env.DB.prepare('SELECT id, nonce, guest_hash, profile FROM rigs WHERE guest_hash=?')
    .bind(await digest(token))
    .first()
  if (!row || !equal(token, await magic(env.GARAGE_KEY, row.id, row.nonce))) deny()
  return row
}

export function assertFeed(request, env) {
  const token = /^Bearer ([\w-]{43,})$/.exec(request.headers.get('authorization'))?.[1]
  if (!token || !env.FEED_TOKEN || !equal(token, env.FEED_TOKEN)) deny()
}

// Only public verification keys are cached. No token or decision is cached.
let jwks, issuer
export async function owner(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (
    !token ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM) ||
    !env.ACCESS_AUD ||
    !env.OWNER_EMAIL
  )
    deny()
  if (issuer !== env.ACCESS_TEAM) {
    issuer = env.ACCESS_TEAM
    jwks = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
  }
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer,
      audience: env.ACCESS_AUD,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'email', 'sub'],
    })
    if (!payload.sub || payload.email.toLowerCase() !== env.OWNER_EMAIL.toLowerCase()) deny()
    return payload.email
  } catch {
    deny()
  }
}
