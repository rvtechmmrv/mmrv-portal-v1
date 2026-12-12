import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'

let app
const get = (path, init) => app.dispatchFetch('https://review.test' + path, init)

before(async () => {
  await import('../scripts/preview.js')
  const script = await readFile('dist/review-worker.js', 'utf8')
  assert.ok(Buffer.byteLength(script) < 800000)
  app = new Miniflare(
    convertV4MiniflareOptions({ cf: false, compatibilityDate: '2026-12-08', modules: true, script })
  )
})
after(() => app?.dispose())

test('phone review bundles only the preview interface with no data connection', async () => {
  const home = await get('/')
  assert.equal(home.status, 200)
  assert.match(home.headers.get('Content-Security-Policy'), /connect-src 'none'/)
  assert.match(home.headers.get('X-Robots-Tag'), /noindex/)
  assert.equal(home.headers.get('Referrer-Policy'), 'no-referrer')
  assert.match(await home.text(), /src="\/app.js"/)
  const js = await (await get('/app.js')).text()
  assert.match(js, /Request preview/)
  assert.doesNotMatch(
    js,
    /\/api\/|mmrv-truck|magicLink|Casey Morgan|rig-imagine|IMAGINE-PRIVATE|\.serviceWorker\.register/
  )
  assert.match(await (await get('/app.css')).text(), /\.hero/)
})

test('public preview refuses owner, API and fixture paths and all writes', async () => {
  for (const path of [
    '/owner',
    '/truck.html',
    '/api/demo',
    '/api/owner',
    '/api/garage',
    '/api/requests',
    '/sw.js',
    '/fixtures/sample.js',
    '/members.json',
    '/constructor',
  ]) {
    assert.equal((await get(path)).status, 404, path)
  }
  assert.equal((await get('/', { method: 'POST' })).status, 405)
  assert.equal((await get('/index.html', { method: 'HEAD' })).body, null)
})

test('gzip browser requests recover the source assets byte for byte', async () => {
  const base = await app.ready
  for (const file of [
    'shop.svg',
    'hill-country.webp',
    'inter.woff2',
    'display.woff2',
    'mark.jpg',
    'app.webmanifest',
    'icon-192.png',
    'icon-512.png',
  ]) {
    const response = await fetch(new URL(file, base), { headers: { 'accept-encoding': 'gzip' } })
    assert.equal(response.status, 200, file)
    assert.equal(response.headers.get('content-encoding'), 'gzip', file)
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(await readFile('dist/public/' + file)), file)
  }
})
