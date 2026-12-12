import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFile, writeFile, copyFile, mkdir, readdir } from 'node:fs/promises'
import { Resvg } from '@resvg/resvg-js'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Caravan } from 'lucide-react'

const dir = 'dist/public/'
await mkdir(dir, { recursive: true })
// Only these audited files enter the static site. Fail closed on stale output.
const assets = ['mark.jpg', 'app.webmanifest', 'hill-country.webp', 'index.html']
const generated = [
  'shop.svg',
  'display.woff2',
  'display-license.txt',
  'inter.woff2',
  'inter-license.txt',
  'icon-192.png',
  'icon-512.png',
  'truck.webmanifest',
  'truck.html',
  'app.js',
  'app.css',
  'sw.js',
]
for (const name of await readdir(dir)) {
  if (![...assets, ...generated].includes(name)) throw Error('Unexpected file in dist/public: ' + name)
}
for (const name of assets) await copyFile('public/' + name, dir + name)
await copyFile('logo-main-v3.svg', dir + 'shop.svg')
await copyFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', dir + 'inter.woff2')
await copyFile('node_modules/@fontsource-variable/inter/LICENSE', dir + 'inter-license.txt')
await copyFile(
  'node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2',
  dir + 'display.woff2'
)
await copyFile('node_modules/@fontsource/barlow-condensed/LICENSE', dir + 'display-license.txt')
const icon = renderToStaticMarkup(
  React.createElement(Caravan, { size: 320, color: '#9aca3c', strokeWidth: 1.65, x: 96, y: 96 })
)
for (const width of [192, 512]) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="108" fill="#1e2429"/>' +
    icon +
    '</svg>'
  await writeFile(
    dir + 'icon-' + width + '.png',
    new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()
  )
}
const manifest = JSON.parse(await readFile(dir + 'app.webmanifest'))
await writeFile(
  dir + 'truck.webmanifest',
  JSON.stringify({
    ...manifest,
    id: '/owner',
    start_url: '/owner',
    name: 'MMRV Truck Mode',
    short_name: 'Truck Mode',
  })
)
const shell = await readFile(dir + 'index.html', 'utf8')
await writeFile(
  dir + 'truck.html',
  shell.replace('/app.webmanifest', '/truck.webmanifest').replace('My RV Garage', 'Truck Mode')
)
const bundle = { bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'eof' }
await Promise.all([
  build({
    ...bundle,
    entryPoints: ['web/app.jsx'],
    outfile: dir + 'app.js',
    jsx: 'automatic',
    external: ['/display.woff2', '/inter.woff2', '/hill-country.webp'],
  }),
  build({ ...bundle, entryPoints: ['src/index.js'], outfile: 'dist/worker.js' }),
])
const template = await readFile('web/sw.js', 'utf8')
const hash = createHash('sha256').update(template)
const files = (await readdir(dir)).filter((name) => name !== 'sw.js' && !name.endsWith('.txt')).sort()
for (const name of files) hash.update(await readFile(dir + name))
await writeFile(
  dir + 'sw.js',
  template
    .replace('__VERSION__', hash.digest('hex').slice(0, 16))
    .replace('__FILES__', JSON.stringify(files.map((name) => '/' + name)))
)
console.log('Built guest and owner apps, offline shell and Worker.')
