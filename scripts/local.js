import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { readFile, readdir } from 'node:fs/promises'
import { build } from 'esbuild'
import { garages, media } from '../fixtures/sample.js'
import { magic, random, digest } from '../src/access.js'
import { profile } from '../src/garage.js'

export const localKey = random()
export const localFeed = random()

async function seed(app) {
  const db = await app.getD1Database('DB')
  const bucket = await app.getR2Bucket('MEDIA')
  for (const name of (await readdir('migrations')).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/' + name, 'utf8')
    const statements = sql
      .replace(/^--.*$/gm, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
    await db.batch(statements.map((s) => db.prepare(s)))
  }
  for (const rig of garages) {
    const nonce = random(),
      hash = await digest(await magic(localKey, rig.id, nonce))
    await db.batch([
      db.prepare('INSERT INTO rigs VALUES (?,?,?,?)').bind(rig.id, nonce, hash, JSON.stringify(profile.parse(rig))),
      db.prepare('INSERT INTO shop_private VALUES (?,?,?)').bind(rig.id, rig.privateNotes, rig.internalCostCents),
      db
        .prepare('INSERT INTO work_cache VALUES (?,?,?,?,?)')
        .bind(rig.id, 1, new Date().toISOString(), JSON.stringify(rig.jobs), JSON.stringify(rig.billing)),
      ...rig.history.map((h) =>
        db.prepare('INSERT INTO history VALUES(?,?,?,?,?)').bind(h.id, rig.id, h.title, h.date, h.summary)
      ),
    ])
    for (const file of [...rig.documents, ...rig.equipment]) {
      const photo = file.photoId,
        key = photo || file.id
      await bucket.put('garage/' + rig.id + '/' + key, await readFile('fixtures/' + media[key]))
      await db
        .prepare('INSERT INTO media(id,rig_id,purpose,parent,content_type,title,date,kind) VALUES(?,?,?,?,?,?,?,?)')
        .bind(
          key,
          rig.id,
          photo ? 'plate' : 'document',
          photo ? file.id : rig.history.find((h) => h.date === file.date).id,
          photo ? 'image/jpeg' : 'application/pdf',
          file.title || null,
          file.date || null,
          file.kind || null
        )
        .run()
    }
  }
}

export async function startLocal({ demo = true, port = 0, origin = 'https://garage.test', options = {} } = {}) {
  const bundle = await build({
    entryPoints: [demo ? 'scripts/demo.js' : 'src/index.js'],
    bundle: true,
    format: 'esm',
    write: false,
  })
  const app = new Miniflare(
    convertV4MiniflareOptions({
      port,
      cf: false,
      host: port ? '0.0.0.0' : '127.0.0.1',
      compatibilityDate: '2026-12-08',
      modules: true,
      script: bundle.outputFiles[0].text,
      assets: {
        routerConfig: { has_user_worker: true },
        directory: './dist/public',
        binding: 'ASSETS',
        run_worker_first: true,
        assetConfig: { html_handling: 'none', not_found_handling: 'none' },
      },
      d1Databases: ['DB'],
      r2Buckets: ['MEDIA'],
      bindings: {
        GARAGE_KEY: localKey,
        FEED_TOKEN: localFeed,
        PORTAL_ORIGIN: origin,
        ACCESS_TEAM: 'https://garage-test.cloudflareaccess.com',
        ACCESS_AUD: 'garage-test',
        OWNER_EMAIL: 'mitch@example.test',
      },
      ...options,
    })
  )
  try {
    await seed(app)
    return app
  } catch (error) {
    await app.dispose()
    throw error
  }
}
