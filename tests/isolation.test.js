import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, test, before, after } from 'node:test'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { garages, media } from '../fixtures/sample.js'
import { localKey, startLocal } from '../scripts/local.js'
import { digest, magic, sign } from '../src/access.js'

const origin = 'https://garage.test'
const auth = (token) => ({ Authorization: `Bearer ${token}` })
const tokenOf = ({ magicLink }) => {
  const url = new URL(magicLink)
  assert.equal(url.origin, origin)
  assert.equal(url.search, '')
  assert.match(url.hash, /^#key=[\w-]{43}$/)
  return url.hash.slice(5)
}
function denied(response) {
  assert.ok([401, 403, 404].includes(response.status), `Unexpected status ${response.status}`)
}
function noCache(response) {
  assert.match(response.headers.get('cache-control') ?? '', /no-store/)
}

describe('Guest isolation across two seeded D1 garages and private R2 media', () => {
  let app, keys
  const get = (path, key) =>
    app.dispatchFetch(new URL(path, origin).href, {
      headers: key ? auth(key) : {},
    })
  before(async () => {
    app = await startLocal({ demo: true })
    const owner = await (await get('/api/owner')).json()
    keys = garages.map(({ id }) => tokenOf(owner.garages.find((rig) => rig.id === id)))
    assert.notEqual(keys[0], keys[1])
  })
  after(() => app?.dispose())

  test('the bearer determines every returned record regardless of supplied rig IDs', async () => {
    const db = await app.getD1Database('DB')
    for (const [i, rig] of garages.entries()) {
      const other = garages[1 - i]
      // A missing fixture must not let a disclosure test pass vacuously.
      const shop = await db.prepare('SELECT * FROM shop_private WHERE rig_id=?').bind(rig.id).first()
      assert.equal(shop.internal_notes, rig.privateNotes)
      assert.equal(shop.internal_cost_cents, rig.internalCostCents)
      const response = await get('/api/garage', keys[i])
      assert.equal(response.status, 200)
      noCache(response)
      const raw = await response.text()
      const view = JSON.parse(raw)
      assert.equal(view.vin, rig.vin)
      for (const field of ['equipment', 'jobs', 'documents', 'billing', 'history']) {
        assert.deepEqual(view[field].map((item) => item.id).sort(), rig[field].map((item) => item.id).sort())
      }
      assert.deepEqual(view.membership, rig.membership.enabled || rig.membership.var ? rig.membership : null)
      assert.doesNotMatch(
        raw,
        /privateNotes|internal_?(cost|notes)|shop_notes|guest_hash|magicLink|nonce|object_key|requests/i
      )
      for (const secret of [
        ...keys,
        other.customer,
        other.vin,
        other.equipment[0].serial,
        ...garages.flatMap((g) => [g.privateNotes, g.internalCostCents]),
      ]) {
        assert.ok(!raw.includes(secret), 'Found a private value in guest JSON')
      }
      const override = await get(`/api/garage?id=${other.id}&rigId=${other.id}`, keys[i])
      if (override.ok) assert.deepEqual(await override.json(), view)
      else assert.equal(override.status, 400)
      denied(await get(`/api/garage/${other.id}`, keys[i]))
    }
  })

  test('no anonymous lookup by name, query string, malformed key or modified key', async () => {
    const changed = (keys[0][0] === 'A' ? 'B' : 'A') + keys[0].slice(1)
    for (const token of [undefined, garages[0].id, keys[0].slice(1), changed]) {
      denied(await get(`/api/garage?key=${keys[0]}`, token))
    }
  })

  test('new private fields in cached JSON and photos from requests never enter the shared garage', async () => {
    const db = await app.getD1Database('DB')
    const safe = await (await get('/api/garage', keys[0])).json()
    await db.batch([
      db
        .prepare(
          `UPDATE rigs SET profile=json_set(profile,
        '$.note','owner only', '$.equipment[0].unitCost',99,
        '$.history',json('[{"title":"Manual title","summary":"Internal notes"}]'),
        '$.membership.perks',json('["Internal perk"]'), '$.membership.due','2031-01-01',
        '$.membership.margin',23, '$.equipment[0].photoId','plate-rear') WHERE id=?`
        )
        .bind(garages[0].id),
      db
        .prepare(
          `UPDATE work_cache SET jobs=json_set(jobs,'$[0].internal','shop'),
        billing=json_set(billing,'$[0].cost',9100) WHERE rig_id=?`
        )
        .bind(garages[0].id),
      db
        .prepare(
          `INSERT INTO media (id,rig_id,purpose,parent,content_type)
        VALUES ('request-photo',?,'request','request-1','image/jpeg')`
        )
        .bind(garages[0].id),
    ])
    assert.deepEqual(await (await get('/api/garage', keys[0])).json(), safe)
    denied(await get('/api/link/request-photo', keys[0]))
  })

  test('photos and PDFs require a valid short signature and the same rig at both steps', async () => {
    for (const [i, id] of [
      [0, 'plate-ac'],
      [0, 'doc-inspection'],
      [1, 'plate-rear'],
    ]) {
      const path = '/api/link/' + id
      denied(await get(path))
      denied(await get(path, keys[1 - i]))
      const issued = await get(path, keys[i])
      noCache(issued)
      const url = new URL((await issued.json()).url, origin)
      assert.equal(url.origin, origin)
      assert.ok(!url.href.includes(keys[i]))
      const file = await get(url, keys[i])
      assert.equal(file.status, 200)
      noCache(file)
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), await readFile('fixtures/' + media[id]))
      denied(await get(url))
      denied(await get(url, keys[1 - i]))
      denied(await get(url.pathname, keys[i]))
      const expires = Number(url.searchParams.get('exp'))
      const remaining = expires - Date.now() / 1000
      assert.ok(remaining > 0 && remaining <= 120, 'Expected a link valid for up to two minutes')
      if (i === 0) {
        const wrongFile = id === 'plate-ac' ? 'doc-inspection' : 'plate-ac'
        denied(await get(url.href.replace(id, wrongFile), keys[i]))
      }
      url.searchParams.set('exp', String(expires - 1))
      denied(await get(url, keys[i]))
      // Re-sign with the fixture secret so only expiration can invalidate this grant.
      const data = `media/${garages[i].id}/${await digest(keys[i])}/${id}/`
      assert.equal(await sign(localKey, data + expires), url.searchParams.get('sig'))
      const past = Math.floor(Date.now() / 1000) - 1
      url.searchParams.set('exp', String(past))
      url.searchParams.set('sig', await sign(localKey, data + past))
      denied(await get(url, keys[i]))
    }
  })

  test('replacing a sticker invalidates both the original bearer and its outstanding media', async () => {
    const [old, other] = keys
    const { url } = await (await get('/api/link/plate-ac', old)).json()
    const rotated = await app.dispatchFetch(origin + '/api/owner/rotate', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: garages[0].id }),
    })
    assert.equal(rotated.status, 200)
    keys[0] = tokenOf(await rotated.json())
    assert.notEqual(keys[0], old)
    denied(await get('/api/garage', old))
    denied(await get('/api/link/plate-ac', old))
    denied(await get(url, old))
    denied(await get(url, keys[0]))
    assert.equal((await (await get('/api/garage', keys[0])).json()).vin, garages[0].vin)
    assert.equal((await (await get('/api/garage', other)).json()).vin, garages[1].vin)
  })
})

test('production serves no demo, legacy member file, raw fixtures or owner data without verified Access', async (t) => {
  const app = await startLocal({ demo: false })
  t.after(() => app.dispose())
  for (const path of [
    '/api/demo',
    '/members.json',
    '/fixtures/sample.js',
    '/fixtures/inspection.pdf',
    '/truth/BUSINESS-TRUTH.md',
    '/worker.js',
    '/WAVE1-QI-LINKS.md',
    '/owner',
    '/api/owner',
  ]) {
    denied(await app.dispatchFetch(origin + path))
  }
  const db = await app.getD1Database('DB')
  const { nonce } = await db.prepare('SELECT nonce FROM rigs WHERE id=?').bind(garages[0].id).first()
  const bearer = auth(await magic(localKey, garages[0].id, nonce))
  assert.equal((await app.dispatchFetch(origin + '/api/garage', { headers: bearer })).status, 200)
  const guestOnly = { ...bearer, Origin: origin, 'Content-Type': 'application/json' }
  for (const action of ['document', 'history', 'quoteiq', 'rig']) {
    denied(
      await app.dispatchFetch(origin + '/api/owner/' + action, {
        headers: guestOnly,
        method: 'POST',
        body: JSON.stringify({ id: garages[1].id, historyId: garages[1].history[0].id }),
      })
    )
  }
  const headers = {
    ...bearer,
    Origin: origin,
    'Content-Type': 'application/json',
    'Cf-Access-Authenticated-User-Email': 'mitch@example.test',
    'Cf-Access-Jwt-Assertion': 'invalid',
  }
  for (const path of ['/owner', '/api/owner', '/api/owner/media/plate-ac']) {
    denied(await app.dispatchFetch(origin + path, { headers }))
  }
  for (const action of ['rotate', 'plate', 'rig', 'document', 'history', 'quoteiq']) {
    denied(
      await app.dispatchFetch(origin + '/api/owner/' + action, {
        headers,
        method: 'POST',
        body: JSON.stringify({ id: garages[0].id }),
      })
    )
  }
})

test('production Access requires a trusted signature, current claims, the garage audience and Mitch', async (t) => {
  const alg = 'RS256',
    kid = 'fixture'
  const { publicKey, privateKey } = await generateKeyPair(alg)
  const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid, alg }] }
  const claims = {
    sub: 'owner',
    email: 'mitch@example.test',
    iss: 'https://garage-test.cloudflareaccess.com',
    aud: ['garage-test'],
    exp: Math.floor(Date.now() / 1000) + 120,
  }
  // Miniflare intercepts all outbound fetches. No live Access tenant or credentials.
  const app = await startLocal({
    demo: false,
    options: {
      outboundService: (req) =>
        req.url === claims.iss + '/cdn-cgi/access/certs'
          ? Response.json(jwks)
          : new Response(null, { status: 404 }),
    },
  })
  t.after(() => app.dispose())
  const request = async (overrides, key = privateKey) => {
    const jwt = await new SignJWT({ ...claims, ...overrides }).setProtectedHeader({ kid, alg }).sign(key)
    return app.dispatchFetch(origin + '/api/owner', { headers: { 'Cf-Access-Jwt-Assertion': jwt } })
  }
  const valid = await request({})
  assert.equal(valid.status, 200)
  noCache(valid)
  const owner = await valid.json()
  assert.equal(owner.email, claims.email)
  assert.equal(owner.demo, false)
  assert.equal(owner.garages.length, garages.length)
  for (const patch of [
    { exp: 1 },
    { exp: undefined },
    { sub: '' },
    { email: 'other@example.test' },
    { aud: ['other-app'] },
    { iss: 'https://other.cloudflareaccess.com' },
  ]) {
    denied(await request(patch))
  }
  denied(await request({}, (await generateKeyPair(alg)).privateKey))
})
