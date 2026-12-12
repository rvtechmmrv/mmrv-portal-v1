import { ZodError } from 'zod'
import { HttpError, assertFeed, deny, guest, json, missing, owner } from './access.js'
import { cacheFeed, cards, saveRig } from './garage.js'
import { addRecord, parseBody, readMedia } from './media.js'
import { retry, submit } from './requests.js'
import { linkQuoteIQ, syncDue } from './sync.js'

async function route(req, env, { authenticate, demo }) {
  const url = new URL(req.url),
    path = url.pathname
  const get = req.method === 'GET',
    post = req.method === 'POST'
  if (post && path === '/api/cache') {
    assertFeed(req, env)
    return cacheFeed(env, await parseBody(req))
  }
  if (post && req.headers.get('Origin') !== url.origin) deny()
  if (path === '/owner' || path === '/api/owner' || path.startsWith('/api/owner/')) {
    const email = await authenticate(req, env)
    if (get && path === '/api/owner') return json({ email, demo, garages: await cards(env, { demo }) })
    const media = /^\/api\/owner\/media\/([\w-]+)$/.exec(path)
    if (get && media) return readMedia(env, media[1])
    if (post) {
      let ownerId
      if (path === '/api/owner/rig' || path === '/api/owner/rotate')
        ownerId = await saveRig(env, await parseBody(req), path.endsWith('/rotate'))
      else if (path === '/api/owner/quoteiq') ownerId = await linkQuoteIQ(env, await parseBody(req))
      else if (path === '/api/owner/plate' || path === '/api/owner/document')
        ownerId = await addRecord(env, req, path.endsWith('/plate'))
      else missing()
      return json((await cards(env, { ownerId, demo }))[0])
    }
  }
  if (get && path === '/api/garage') return json((await cards(env, { guest: await guest(req, env), demo }))[0])
  if (post && path === '/api/requests') return submit(req, env, await guest(req, env), demo)
  const media = /^\/api\/(link|media)\/([\w-]+)$/.exec(path)
  if (get && media) return readMedia(env, media[2], await guest(req, env), url, media[1] === 'link')
  if (!get || path.startsWith('/api/')) missing()
  if (['/', '/owner', '/index.html'].includes(path))
    return env.ASSETS.fetch(new Request(new URL(path === '/owner' ? '/truck.html' : '/index.html', url)))
  return env.ASSETS.fetch(new Request(url))
}

export async function handle(req, env, services) {
  let response
  try {
    response = await route(req, env, services)
  } catch (e) {
    if (e instanceof HttpError) response = json({ error: e.message }, e.status)
    else if (e instanceof ZodError || e instanceof SyntaxError)
      response = json({ error: 'Check your entries and try again.' }, 400)
    else {
      console.error(JSON.stringify({ event: 'garage_error', type: e?.name }))
      response = json({ error: 'We hit a snag. Please try again.' }, 500)
    }
  }
  const result = new Response(response.body, response)
  const h = result.headers
  h.set('Cache-Control', 'private, no-store')
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('X-Robots-Tag', 'noindex, nofollow')
  h.set('Referrer-Policy', 'no-referrer')
  h.set('Cross-Origin-Resource-Policy', 'same-origin')
  h.set(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' blob: data:; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  )
  return result
}

export default {
  fetch(request, env) {
    return handle(request, env, { authenticate: owner, demo: false })
  },
  async scheduled(_event, env) {
    await Promise.all([retry(env), syncDue(env)])
  },
}
