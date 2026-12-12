import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { before, after, test } from 'node:test'
import { generateKeyPair, SignJWT, exportJWK } from 'jose'
import { startLocal, localKey, localFeed } from '../scripts/local.js'
import { garages } from '../fixtures/sample.js'
import { projectQuoteIQ } from '../src/quoteiq.js'

const origin = 'https://garage.test',
  issuer = 'https://team.cloudflareaccess.com'
const [rig, second] = garages
const mapping = { id: rig.id, customerId: 'contact-1', addressId: 'address-1' }
const bindings = {
  ACCESS_TEAM: issuer,
  ACCESS_AUD: 'our-garage',
  OWNER_EMAIL: 'owner@example.test',
  GARAGE_KEY: localKey,
  PORTAL_ORIGIN: origin,
  FEED_TOKEN: localFeed,
  QUOTEIQ_MCP_URL: 'https://quoteiq.example.test/mcp',
  QUOTEIQ_TOKEN: 'test',
}
let app,
  db,
  access,
  token,
  sourceName,
  sourceVin,
  duringPull,
  sourceRoof = 'EPDM',
  paid = false,
  fail = false,
  invocations = 0
const get = (path, headers) => app.dispatchFetch(origin + path, { headers })
async function post(path, obj, headers = access) {
  const form = obj instanceof FormData ? new Request(origin, { method: 'POST', body: obj }) : null
  return app.dispatchFetch(origin + path, {
    method: 'POST',
    headers: {
      ...headers,
      Origin: origin,
      'content-type': form?.headers.get('content-type') || 'application/json',
    },
    body: form ? await form.arrayBuffer() : JSON.stringify(obj),
  })
}
const guest = async () => (await get('/api/garage', { Authorization: 'Bearer ' + token })).json()
const owner = async () => (await (await get('/api/owner', access)).json()).garages.find((g) => g.id === rig.id)
const refresh = async () => {
  await db.prepare('UPDATE quoteiq_links SET next_attempt=0').run()
  await (await app.getWorker()).scheduled()
}
async function prepareLinked(completed = false) {
  sourceName = rig.customer
  sourceVin = rig.vin
  fail = false
  paid = completed
  if ((await owner()).quoteiq) await refresh()
  else assert.equal((await post('/api/owner/quoteiq', mapping)).status, 200)
}
function row(id, status) {
  return {
    id,
    status,
    dates: { created_at: '2026-08-10T14:00:00Z', schedule_starts_at: '2026-08-14T14:00:00Z' },
    raw: {
      doc_id: id,
      customer_id: mapping.customerId,
      address_id: mapping.addressId,
      customer_address_id: mapping.addressId,
      internal_comment: 'PRIVATE-COMMENT',
      service_list: [{ service_name: 'Winterization', service_description: 'PRIVATE-LINE' }],
    },
    amounts: { total: 275, paid_amount: 75 },
  }
}
before(async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  access = {
    'Cf-Access-Jwt-Assertion': await new SignJWT({ email: bindings.OWNER_EMAIL })
      .setSubject('owner')
      .setIssuer(issuer)
      .setAudience(bindings.ACCESS_AUD)
      .setExpirationTime('10m')
      .setProtectedHeader({ alg: 'RS256', kid: 'local' })
      .sign(privateKey),
  }
  const outboundService = async (req) => {
    if (req.url === issuer + '/cdn-cgi/access/certs')
      return Response.json({ keys: [{ ...(await exportJWK(publicKey)), alg: 'RS256', kid: 'local' }] })
    assert.equal(req.url, bindings.QUOTEIQ_MCP_URL)
    invocations++
    const { method, id, params } = await req.json()
    if (fail) return new Response('PRIVATE-FAILURE', { status: 503 })
    const respond = (result) => Response.json({ jsonrpc: '2.0', id, result })
    if (method === 'initialize') return respond({ protocolVersion: '2025-11-25' })
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    const name = params.name
    if (name === 'estimates_list' && duringPull) {
      await duringPull()
      duringPull = undefined
    }
    const [first_name, last_name] = sourceName.split(' ')
    const data = {
      customers_list: [
        {
          id: mapping.customerId,
          raw: {
            doc_id: mapping.customerId,
            first_name,
            last_name,
            notes: 'PRIVATE-NOTES',
            customer_addresses_list: [{ place_id: mapping.addressId, rig: { vin: sourceVin, roof: sourceRoof } }],
          },
        },
      ],
      schedules_list: [row('schedule', paid ? 'Done' : 'Pending')],
      invoices_list: [row('invoice', paid ? 'Paid' : 'Pending')],
      estimates_list: [],
    }
    return respond({
      structuredContent: { actionKey: name, status: 'executed', execution: { data: { records: data[name] } } },
    })
  }
  app = await startLocal({ demo: false, options: { bindings, outboundService } })
  db = await app.getD1Database('DB')
  token = (await owner()).magicLink.split('#key=')[1]
})
after(() => app?.dispose())

test('a saved garage cannot be reassigned before QuoteIQ linking, even by clearing its VIN', async () => {
  const original = await guest()
  const path = '/api/owner/rig'
  const fresh = await post(path, { ...second, id: undefined, vin: '' })
  assert.equal(fresh.status, 200)
  const empty = await fresh.json()
  assert.equal((await post(path, { ...empty, vin: second.vin })).status, 200)
  const saved = await owner()
  assert.equal(saved.quoteiq, null)
  for (const change of [{ customer: second.customer }, { vin: second.vin }, { vin: '' }]) {
    const response = await post(path, { ...saved, ...change })
    assert.equal(response.status, 409)
    assert.match((await response.json()).error, /new garage/i)
  }
  assert.deepEqual(await guest(), original)
})

test('the QuoteIQ migration disables legacy seasonal enrollment and preserves current plans and profiles', async () => {
  const sql = new DatabaseSync(':memory:')
  try {
    sql.exec(await readFile('migrations/0001_garage.sql', 'utf8'))
    const enrollments = [
      { enabled: true, due: '2027-01-01', perks: ['Checkup'] },
      { enabled: true, due: null },
      { enabled: true, perks: [] },
      { enabled: true },
      { enabled: true, var: false },
      { enabled: false, var: true },
      { enabled: true, var: true },
    ]
    const seed = sql.prepare('INSERT INTO rigs(id,nonce,guest_hash,profile) VALUES (?,?,?,?)')
    for (const [i, membership] of enrollments.entries()) {
      seed.run(String(i), 'nonce', String(i), JSON.stringify({ customer: 'Test Guest', membership }))
    }
    sql.exec(await readFile('migrations/0005_quoteiq.sql', 'utf8'))
    const profiles = sql.prepare('SELECT profile FROM rigs ORDER BY id').all()
    for (const [i, { profile }] of profiles.entries()) {
      assert.deepEqual(JSON.parse(profile), {
        customer: 'Test Guest',
        membership: i < 3 ? { enabled: false, var: false } : enrollments[i],
      })
    }
  } finally {
    sql.close()
  }
})

test('a conflicting alternate service address excludes the entire job, invoice or estimate', async () => {
  const conflict = (id, status, field) => {
    const value = row(id, status)
    value.raw[field] = 'other-rig'
    return value
  }
  const projected = await projectQuoteIQ(mapping, {
    customers_list: [
      {
        id: mapping.customerId,
        raw: {
          doc_id: mapping.customerId,
          first_name: 'Test',
          customer_addresses_list: [{ place_id: mapping.addressId }],
        },
      },
    ],
    schedules_list: [conflict('one', 'Pending', 'address_id'), conflict('two', 'Done', 'address_id')],
    invoices_list: [
      conflict('three', 'Paid', 'customer_address_id'),
      conflict('four', 'Pending', 'customer_address_id'),
    ],
    estimates_list: [conflict('five', 'Open', 'customer_address_id')],
  })
  assert.deepEqual(projected, { profile: { customer: 'Test' }, jobs: [], billing: [], history: [] })
})

test('owner mapping verifies customer, VIN and access before exposing new data', async () => {
  const path = '/api/owner/quoteiq'
  assert.equal((await post(path, mapping, { Authorization: 'Bearer ' + token })).status, 403)
  sourceName = second.customer
  assert.equal((await post(path, mapping)).status, 409)
  sourceVin = rig.vin
  assert.equal((await post(path, mapping)).status, 409)
  sourceName = rig.customer
  sourceVin = second.vin
  assert.equal((await post(path, mapping)).status, 409)
  assert.equal((await owner()).quoteiq, null)
  assert.equal((await guest()).vin, rig.vin)
  sourceVin = rig.vin
  const result = await post(path, mapping)
  assert.equal(result.status, 200)
  const linked = await result.json()
  assert.equal(linked.quoteiq.customerId, mapping.customerId)
  assert.equal(linked.quoteiq.addressId, mapping.addressId)
  assert.ok(linked.quoteiq.syncedAt)
  assert.equal(linked.roof, 'EPDM')
  assert.equal(linked.make, rig.make)
  assert.equal(linked.equipment.length, rig.equipment.length)
  const reads = invocations
  const card = await guest()
  assert.equal(card.jobs[0].stage, 'Booked')
  assert.equal(card.billing[0].amountCents, 20000)
  assert.deepEqual(card.history, [])
  assert.deepEqual(card.documents, [])
  assert.equal((await get('/api/link/' + rig.documents[0].id, { Authorization: 'Bearer ' + token })).status, 404)
  assert.doesNotMatch(JSON.stringify(card), /quoteiq":|contact-1|address-1|PRIVATE-/)
  assert.equal(invocations, reads)
  assert.equal((await post(path, { ...mapping, addressId: 'other' })).status, 409)
  assert.equal((await post(path, { ...mapping, id: second.id })).status, 409)
})

test('scheduled pulls preserve membership, block old cache pushes and retain good data on transport failures', async () => {
  await prepareLinked()
  const p = await owner()
  const updated = await post('/api/owner/rig', {
    ...p,
    roof: 'Modified',
    membership: { enabled: false, var: true },
  })
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).roof, p.roof)
  assert.equal((await post('/api/owner/rig', { ...p, vin: second.vin })).status, 409)
  const push = await post(
    '/api/cache',
    { rigId: rig.id, asOf: new Date().toISOString(), revision: 9000000000000, jobs: [], billing: [] },
    { Authorization: 'Bearer ' + localFeed }
  )
  assert.equal((await push.json()).updated, false)
  const current = await guest()
  const reads = invocations
  await (await app.getWorker()).scheduled()
  assert.equal(invocations, reads)
  fail = true
  await refresh()
  assert.deepEqual(await guest(), current)
  fail = false
  sourceVin = second.vin
  await refresh()
  assert.deepEqual(await guest(), current)
  sourceVin = rig.vin
  sourceRoof = 'Fiberglass'
  paid = true
  await refresh()
  const next = await guest()
  assert.equal(next.roof, 'Fiberglass')
  assert.equal(next.vin, rig.vin)
  assert.deepEqual(next.membership, { enabled: false, var: true })
  assert.deepEqual(next.billing, [])
  assert.deepEqual(next.jobs, [])
  assert.equal(next.history.length, 2)
  assert.doesNotMatch(JSON.stringify(next), /PRIVATE-|address-1|contact-1|20000/)
})

test('owner attaches reports to synced history only; removing a source record revokes its document', async () => {
  await prepareLinked(true)
  const [entry] = (await guest()).history
  const data = new FormData()
  data.set('id', rig.id)
  data.set('historyId', entry.id)
  data.set('kind', 'Inspection report')
  data.set('document', new File([await readFile('fixtures/inspection.pdf')], 'r.pdf', { type: 'application/pdf' }))
  const response = await post('/api/owner/document', data)
  assert.equal(response.status, 200)
  const [doc] = (await response.json()).documents
  assert.equal(doc.historyId, entry.id)
  await refresh()
  assert.equal((await guest()).documents[0].id, doc.id)
  const auth = { Authorization: 'Bearer ' + token }
  const link = await (await get('/api/link/' + doc.id, auth)).json()
  assert.equal((await get(link.url, auth)).status, 200)
  paid = false
  await refresh()
  assert.deepEqual((await guest()).documents, [])
  assert.equal((await get(link.url, auth)).status, 404)
})

test('concurrent profile edits or loss of the scheduled lease block the whole stale snapshot', async () => {
  await prepareLinked()
  const original = await guest()
  paid = true
  sourceRoof = 'A stale roof value'
  duringPull = () =>
    db.prepare("UPDATE quoteiq_links SET write_key='lease-taken' WHERE rig_id=?").bind(rig.id).run()
  await refresh()
  assert.equal(duringPull, undefined)
  assert.deepEqual(await guest(), original)

  duringPull = () =>
    db
      .prepare("UPDATE rigs SET profile=json_set(profile,'$.solar','New installation') WHERE id=?")
      .bind(rig.id)
      .run()
  await refresh()
  assert.equal(duringPull, undefined)
  assert.deepEqual(await guest(), { ...original, solar: 'New installation' })
  await refresh()
  const next = await guest()
  assert.equal(next.solar, 'New installation')
  assert.equal(next.roof, sourceRoof)
  assert.equal(next.jobs.length, 0)
  assert.equal(next.history.length, 2)
})

test('a matching VIN cannot transfer a garage to a new guest during a scheduled pull', async () => {
  await prepareLinked()
  const original = await guest()
  sourceName = second.customer
  paid = true
  await refresh()
  assert.deepEqual(await guest(), original)
  sourceName = rig.customer.toUpperCase()
  await refresh()
  const next = await guest()
  assert.equal(next.history.length, 2)
  assert.equal(next.customer.toLowerCase(), original.customer.toLowerCase())
})
