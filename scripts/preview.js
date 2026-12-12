// Standalone, read-only Workers preview. There are no bindings or external assets.
// Run after npm run build. The public app and owner entry points stay out of this bundle.
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { gzipSync } from 'node:zlib'

const files = {
  'index.html': 'text/html; charset=utf-8',
  'hill-country.webp': 'image/webp',
  'shop.svg': 'image/svg+xml',
  'mark.jpg': 'image/jpeg',
  'icon-192.png': 'image/png',
  'icon-512.png': 'image/png',
  'app.webmanifest': 'application/manifest+json',
  'inter.woff2': 'font/woff2',
  'display.woff2': 'font/woff2',
  'inter-license.txt': 'text/plain; charset=utf-8',
  'display-license.txt': 'text/plain; charset=utf-8',
}
const bundled = await build({
  entryPoints: ['web/review.jsx'],
  bundle: true,
  write: false,
  jsx: 'automatic',
  target: 'es2022',
  format: 'esm',
  outfile: 'app.js',
  minify: true,
  external: Object.keys(files).map((name) => '/' + name),
  plugins: [
    {
      name: 'block-live-data',
      setup(ctx) {
        ctx.onLoad({ filter: /[/\\]web[/\\]api\.js$/ }, () => ({
          contents: "export function getFile(){throw Error('Preview only')} export const sendRequest=getFile",
        }))
        ctx.onLoad({ filter: /[/\\](fixtures|web[/\\](Owner\.jsx|app\.jsx|truck\.js))\b/ }, () => {
          throw Error('A private or fixture module was imported into review')
        })
      },
    },
  ],
})

const assets = {}
function add(name, type, bytes) {
  assets['/' + name] = [type, gzipSync(bytes, { level: 9 }).toString('base64')]
}
for (const [name, type] of Object.entries(files)) {
  add(name, type, await readFile('dist/public/' + name))
}
for (const { path, contents } of bundled.outputFiles) {
  add(basename(path), path.endsWith('.css') ? 'text/css' : 'text/javascript', contents)
}

// This function is emitted as Worker source with just the compressed asset map.
function fetchReview(request) {
  const path = new URL(request.url).pathname
  const asset = assets[path === '/' ? '/index.html' : path]
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'no-cache',
    'Content-Security-Policy':
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; font-src 'self'; img-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  }
  if (!asset) return new Response(null, { status: 404, headers })
  if (!['GET', 'HEAD'].includes(request.method))
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } })
  const [type, payload] = asset
  headers['Content-Type'] = type
  headers.Vary = 'Accept-Encoding'
  const gzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers.get('accept-encoding') || '')
  if (gzip) headers['Content-Encoding'] = 'gzip'
  if (request.method === 'HEAD') return new Response(null, { headers })
  const bytes = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(payload)
    : Uint8Array.from(atob(payload), (c) => c.charCodeAt(0))
  if (gzip) return new Response(bytes, { headers, encodeBody: 'manual' })
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')), { headers })
}

const script =
  'const assets=' + JSON.stringify(assets) + ';\nexport default {fetch:' + fetchReview.toString() + '}\n'
const size = Buffer.byteLength(script)
if (size >= 800000) throw Error('Worker review bundle exceeds upload limit (' + size + ' bytes)')
await writeFile('dist/review-worker.js', script)
console.log('Read-only phone preview built (' + size + ' bytes)')
