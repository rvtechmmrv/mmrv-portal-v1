// Only the in-memory development instance imports this entry.
import { handle } from '../src/index.js'
import { magic } from '../src/access.js'
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method === 'GET' && url.pathname === '/api/demo') {
      const rig = await env.DB.prepare("SELECT id,nonce FROM rigs WHERE id='rig-imagine'").first()
      return Response.json(
        { token: await magic(env.GARAGE_KEY, rig.id, rig.nonce) },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }
    // The authenticated Cloud preview terminates TLS before forwarding.
    if (request.headers.get('Origin') === env.PORTAL_ORIGIN && url.origin !== env.PORTAL_ORIGIN) {
      request = new Request(new URL(url.pathname, env.PORTAL_ORIGIN), request)
    }
    const result = await handle(request, env, { authenticate: () => 'mitch@example.test', demo: true })
    if (result.headers.get('Content-Type')?.startsWith('text/html')) {
      return new HTMLRewriter()
        .on('html', {
          element: (el) => {
            el.setAttribute('data-demo', '')
          },
        })
        .transform(result)
    }
    return result
  },
}
