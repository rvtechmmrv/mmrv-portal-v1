import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { before, after, beforeEach, describe, test } from 'node:test'
import { garages } from '../fixtures/sample.js'
import { localFeed, localKey, startLocal } from '../scripts/local.js'
import { magic } from '../src/access.js'

const origin = 'https://garage.test'
const auth = (token) => ({ Authorization: 'Bearer ' + token })
const jpg = new File([await readFile('fixtures/plate-ac.jpg')], 'unit.jpg', { type: 'image/jpeg' })
const pdf = new File([await readFile('fixtures/inspection.pdf')], 'report.pdf', { type: 'application/pdf' })

function api(app) {
  const get = (path, token) => app.dispatchFetch(origin + path, { headers: token ? auth(token) : {} })
  const post = async (path, data, headers = {}) => {
    // Let the browser-compatible encoder handle boundaries, then pass bytes to Miniflare.
    const form = data instanceof FormData
    const body = form ? new Request(origin, { method: 'POST', body: data }) : null
    return app.dispatchFetch(origin + path, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': form ? body.headers.get('Content-Type') : 'application/json',
        ...headers,
      },
      body: form ? await body.arrayBuffer() : JSON.stringify(data),
    })
  }
  return { get, post }
}
function form(fields, files = []) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.append(key, value)
  for (const file of files) data.append('photo', file)
  return data
}
async function checked(response, status = 200) {
  const data = await response.json()
  assert.equal(response.status, status, data.error)
  return data
}

describe('Garage updates and Shop App cache', () => {
  let app, get, post, token
  before(async () => {
    app = await startLocal()
    ;({ get, post } = api(app))
    token = (await checked(await get('/api/demo'))).token
  })
  after(() => app?.dispose())

  test('only authenticated, strictly typed, newer snapshots with the correct QuoteIQ guest links are accepted', async () => {
    const invoice = { ...garages[0].billing[0], url: 'https://quoteiq-2.web.app/invoices/Test_5' }
    const estimate = { ...garages[1].billing[0], url: 'https://quoteiq-2.web.app/estimates/Test-4' }
    const job = { ...garages[0].jobs[0], stage: 'Ready to Schedule' }
    const snapshot = {
      rigId: garages[0].id,
      revision: 3,
      asOf: '2026-12-11T23:00:00Z',
      jobs: [job],
      billing: [invoice, estimate],
    }
    const push = (changes = {}, key = localFeed) => post('/api/cache', { ...snapshot, ...changes }, auth(key))
    assert.equal((await push({}, token)).status, 403)
    assert.equal((await push({ rigId: 'unknown-rig' })).status, 404)
    for (const change of [
      { revision: 0 },
      { notes: 'internal' },
      { history: [{ ...garages[0].history[0], summary: 'Shop-only comments' }] },
      { membership: { enabled: false, var: true } },
      { jobs: [{ ...job, stage: 'Waiting' }] },
      { jobs: [{ ...job, shopNote: 'private' }] },
      { billing: [{ ...invoice, cost: 33 }] },
      { billing: [{ ...invoice, url: estimate.url }] },
      ...[
        'http://quoteiq-2.web.app/invoices/Test',
        'https://quoteiq-2.web.app.example.test/invoices/Test',
        'https://quoteiq-2.web.app/invoices/Test?token=a',
        'https://quoteiq-2.web.app/invoices/../Test',
      ].map((url) => ({ billing: [{ ...invoice, url }] })),
    ])
      assert.equal((await push(change)).status, 400)
    assert.deepEqual(await checked(await push()), { updated: true })
    for (const revision of [3, 2]) {
      assert.deepEqual(await checked(await push({ revision, billing: [], jobs: [] })), { updated: false })
    }
    const view = await checked(await get('/api/garage', token))
    assert.deepEqual(view.jobs, snapshot.jobs)
    assert.deepEqual(view.billing, snapshot.billing)
    assert.equal(view.asOf, snapshot.asOf)
    await checked(await push({ revision: 4, jobs: [], billing: [] }))
    const closed = await checked(await get('/api/garage', token))
    assert.deepEqual([closed.jobs, closed.billing], [[], []])
  })

  test('owner creates and edits a rig, controls membership and cannot save duplicate equipment IDs', async () => {
    const { customer, year, make, model, type, vin, roof, battery, solar, membership, equipment } = garages[1]
    const profile = { customer, year, make, model, type, vin, roof, battery, solar, membership, equipment }
    const save = (data) => post('/api/owner/rig', data)
    assert.equal((await post('/api/owner/rig', profile, { Origin: 'https://other.test' })).status, 403)
    const created = await checked(await save(profile))
    const key = new URL(created.magicLink).hash.slice(5)
    const view = () => get('/api/garage', key).then((res) => checked(res))
    assert.equal((await view()).membership, null)
    assert.ok(
      (await view()).equipment.every((item) => !item.photoId),
      'No photos inherited from the other rig'
    )
    const edits = { ...profile, id: created.id, roof: 'EPDM', membership: { ...membership, enabled: true } }
    const changed = await checked(await save(edits))
    assert.equal(changed.magicLink, created.magicLink)
    assert.equal((await view()).roof, edits.roof)
    assert.deepEqual((await view()).membership, edits.membership)
    for (const enabled of [true, false]) {
      const plan = { enabled, var: true }
      await checked(await save({ ...edits, membership: plan }))
      assert.deepEqual((await view()).membership, plan)
    }
    assert.equal((await save({ ...edits, membership: { enabled: false, var: 'false' } })).status, 400)
    assert.equal((await save({ ...edits, equipment: [...equipment, equipment[0]] })).status, 400)
    assert.equal((await view()).equipment.length, equipment.length)
    await checked(await save({ ...profile, id: created.id }))
    assert.equal((await view()).membership, null)
  })

  test('even a signed-in owner cannot author a service event or overwrite a completed job', async () => {
    const before = await checked(await get('/api/garage', token))
    const { id } = garages[0]
    const entry = { title: 'Manual job', date: '2026-12-11', summary: 'Private notes' }
    const response = await post(
      '/api/owner/history',
      form({ id, ...entry, document: pdf, kind: 'Inspection report' })
    )
    assert.equal(response.status, 404)
    const { garages: cards } = await checked(await get('/api/owner'))
    const rig = cards.find((r) => r.id === id)
    const overwrite = await post('/api/owner/rig', { ...rig, history: [{ ...entry, id: rig.history[0].id }] })
    // The rig editor accepts a garage card, but only profile fields may persist.
    await checked(overwrite)
    const after = await checked(await get('/api/garage', token))
    assert.deepEqual(after.history, before.history)
    assert.deepEqual(after.documents, before.documents)
  })

  test('PDFs attach only to an existing job for the same rig and inherit the job title and date', async () => {
    const before = await checked(await get('/api/garage', token))
    const event = before.history.find((h) => h.id === 'furnace-repair')
    const kind = 'Service report'
    const upload = (document, historyId = event.id) =>
      post('/api/owner/document', form({ id: garages[0].id, historyId, kind, document }))
    const invalid = new File([jpg], 'bad.pdf', { type: 'application/pdf' })
    assert.equal((await upload(invalid)).status, 400)
    for (const historyId of ['', 'missing', garages[1].history[0].id]) {
      assert.equal((await upload(pdf, historyId)).status, 404)
    }
    const unchanged = await checked(await get('/api/garage', token))
    assert.deepEqual(unchanged.history, before.history)
    assert.deepEqual(unchanged.documents, before.documents)
    // Even if an old client sends editable event fields, only the linked job supplies them.
    const owner = await checked(
      await post(
        '/api/owner/document',
        form({
          id: garages[0].id,
          historyId: event.id,
          kind,
          document: pdf,
          title: 'Manual title',
          date: '2026-12-09',
          summary: 'Internal only',
        })
      )
    )
    const view = await checked(await get('/api/garage', token))
    assert.deepEqual(view.history, before.history)
    assert.equal(view.documents.length, before.documents.length + 1)
    const added = view.documents.find((doc) => doc.historyId === event.id && doc.kind === kind)
    assert.ok(added)
    assert.equal(added.title, event.title)
    assert.equal(added.date, event.date)
    assert.ok(owner.documents.some((doc) => doc.id === added.id))
    const { url } = await checked(await get('/api/link/' + added.id, token))
    const file = await get(url, token)
    assert.equal(file.headers.get('Content-Type'), 'application/pdf')
    assert.match(file.headers.get('Content-Disposition'), /^attachment/)
    assert.deepEqual(await file.arrayBuffer(), await pdf.arrayBuffer())
  })

  test('owner sees mapped service names and scopes, guest responses exclude the private request', async () => {
    const key = crypto.randomUUID()
    const note = 'Only show June this extra request detail.'
    const data = form({ kind: 'service', serviceId: 'water-inspect', equipmentId: 'ac-front', note })
    data.append('serviceId', 'other')
    const response = await post('/api/requests', data, { ...auth(token), 'Idempotency-Key': key })
    const { id } = await checked(response, 201)
    const owner = await checked(await get('/api/owner'))
    const request = owner.garages.find((g) => g.id === garages[0].id).requests.find((q) => q.id === id)
    assert.deepEqual(request.services, ['Water Heater Flush', 'General Repair'])
    assert.deepEqual(request.scopes, ['Water Heater Drain & Inspect', 'Something else'])
    assert.deepEqual(request.equipmentIds, ['ac-front'])
    assert.equal(request.note, note)
    assert.deepEqual(owner.garages.find((g) => g.id === garages[1].id).requests, [])
    const guest = await checked(await get('/api/garage', token))
    assert.ok(!('requests' in guest))
    for (const secret of [note, id, ...request.scopes]) assert.ok(!JSON.stringify(guest).includes(secret))
  })

  test('plate upload retries are idempotent and the previous plate stops resolving', async () => {
    const item = garages[0].equipment[0]
    const old = await checked(await get('/api/link/' + item.photoId, token))
    const key = crypto.randomUUID()
    const upload = () =>
      post('/api/owner/plate', form({ id: garages[0].id, equipmentId: item.id, photo: jpg }), {
        'Idempotency-Key': key,
      })
    const first = (await checked(await upload())).equipment[0].photoId
    assert.notEqual(first, item.photoId)
    assert.equal((await checked(await upload())).equipment[0].photoId, first)
    assert.equal((await get(old.url, token)).status, 404)
    const { url } = await checked(await get('/api/link/' + first, token))
    assert.deepEqual(await (await get(url, token)).arrayBuffer(), await jpg.arrayBuffer())
  })
})

describe('Service requests through the production Worker and local Records substitute', () => {
  let app, db, token, get, post, accepting
  const calls = []
  const springCheckup = () => form({ kind: 'service', serviceId: 'spring' })
  const send = (data, key = crypto.randomUUID()) =>
    post('/api/requests', data, { ...auth(token), 'Idempotency-Key': key })
  const count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM requests').first()).n
  before(async () => {
    app = await startLocal({
      demo: false,
      options: {
        bindings: {
          GARAGE_KEY: localKey,
          PORTAL_ORIGIN: origin,
          QUEUE_TOKEN: 'q'.repeat(43),
          QUEUE_CLIENT_ID: 'fixture-id',
          QUEUE_CLIENT_SECRET: 'fixture-secret',
        },
        outboundService: async (req) => {
          calls.push({ url: req.url, key: req.headers.get('Idempotency-Key'), body: await req.text() })
          return Response.json({ results: [{ line: 1, status: accepting ? 'applied' : 'refused', id: 'C-0034' }] })
        },
      },
    })
    ;({ get, post } = api(app))
    db = await app.getD1Database('DB')
    const { nonce } = await db.prepare('SELECT nonce FROM rigs WHERE id=?').bind(garages[0].id).first()
    token = await magic(localKey, garages[0].id, nonce)
  })
  beforeEach(async () => {
    // Reset only the temporary, in-memory outbox between test cases.
    await db.prepare('DELETE FROM requests').run()
    accepting = true
    calls.length = 0
  })
  after(() => app?.dispose())

  test('foreign equipment, empty service, excess or invalid photos and keys create no rows', async () => {
    const service = { kind: 'service', equipmentId: 'ac-front' }
    const fake = new File([pdf], 'fake.jpg', { type: 'image/jpeg' })
    const large = new File([jpg, new Uint8Array(5 * 1024 * 1024)], 'large.jpg', { type: 'image/jpeg' })
    for (const bad of [
      form({ kind: 'service' }),
      form({ kind: 'service', equipmentId: 'ac-rear' }),
      form(service, [jpg, jpg, jpg, jpg]),
      form(service, [jpg, fake]),
      form(service, [pdf]),
      form(service, [large]),
    ])
      assert.equal((await send(bad)).status, 400)
    assert.equal((await send(springCheckup(), 'missing-uuid')).status, 400)
    assert.equal(await count(), 0)
    assert.equal(calls.length, 0)
  })

  test('one request with three photos survives refusal, replay and scheduled retry without duplicate delivery', async () => {
    accepting = false
    const key = crypto.randomUUID()
    const note = 'Private guest note for June.'
    const data = form({ kind: 'service', note, equipmentId: 'ac-front' }, [jpg, jpg, jpg])
    const pending = await checked(await send(data, key), 202)
    assert.equal(pending.state, 'pending')
    assert.deepEqual(await checked(await send(data, key)), pending)
    assert.equal(await count(), 1)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'https://mmrv-records.mmrv-ops-relay.workers.dev/v1/queue')
    assert.equal(calls[0].key, pending.id)
    const { lane, lines } = JSON.parse(calls[0].body)
    assert.equal(lane, 'june')
    assert.equal(lines.length, 1)
    assert.equal(lines[0].fields.Owner, 'June')
    assert.match(lines[0].body, /QuoteIQ services: General Repair/)
    assert.equal(lines[0].fields.Ref, origin + '/owner?request=' + pending.id)
    assert.ok(!calls[0].body.includes(note) && !calls[0].body.includes(token))
    const { photos } = await db.prepare('SELECT photos FROM requests').first()
    const photoIds = JSON.parse(photos)
    assert.equal(new Set(photoIds).size, 3)
    const bucket = await app.getR2Bucket('MEDIA')
    for (const id of photoIds) {
      assert.equal((await get('/api/link/' + id, token)).status, 404)
      assert.equal((await bucket.head('garage/' + garages[0].id + '/' + id)).size, jpg.size)
    }
    assert.ok(!(await (await get('/api/garage', token)).text()).includes(note))
    accepting = true
    const worker = await app.getWorker()
    await worker.scheduled()
    assert.equal(calls.length, 1, 'Lease prevents immediate retries')
    await db.prepare('UPDATE requests SET next_attempt=0').run()
    await worker.scheduled()
    await worker.scheduled()
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1], calls[0])
    const sent = await checked(await send(data, key))
    assert.deepEqual(sent, { ...pending, state: 'sent' })
    assert.equal((await db.prepare('SELECT receipt FROM requests').first()).receipt, 'C-0034')
    assert.equal(await count(), 1)
  })

  test('simultaneous taps with one key produce only one upstream row', async () => {
    const key = crypto.randomUUID()
    const responses = await Promise.all([send(springCheckup(), key), send(springCheckup(), key)])
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 201])
    assert.equal((await responses[0].json()).id, (await responses[1].json()).id)
    assert.equal(await count(), 1)
    assert.equal(calls.length, 1)
    const { lane, lines } = JSON.parse(calls[0].body)
    assert.equal(lane, 'june')
    assert.equal(lines.length, 1)
    assert.equal(lines[0].body, 'QuoteIQ services: Spring Bloom')
  })

  test('unconfirmed deliveries older than the automatic retry window go to manual review', async () => {
    accepting = false
    await checked(await send(springCheckup()), 202)
    await db
      .prepare('UPDATE requests SET created=?, next_attempt=0')
      .bind(Date.now() - 7 * 86400000)
      .run()
    await (await app.getWorker()).scheduled()
    assert.equal((await db.prepare('SELECT state FROM requests').first()).state, 'review')
    assert.equal(calls.length, 1)
  })

  test('simultaneous checkups stop at five per rig per hour and allow a new request after expiry', async () => {
    const responses = await Promise.all(Array.from({ length: 7 }, () => send(springCheckup())))
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 201, 201, 201, 201, 429, 429])
    assert.equal(await count(), 5)
    assert.equal(calls.length, 5)
    await db
      .prepare('UPDATE requests SET created=?')
      .bind(Date.now() - 3601000)
      .run()
    assert.equal((await send(springCheckup())).status, 201)
  })
})

test('R2 storage and monthly write reservations stop excess uploads before contacting R2', async (t) => {
  const app = await startLocal()
  t.after(() => app.dispose())
  const db = await app.getD1Database('DB')
  const { get, post } = api(app)
  const { token } = await checked(await get('/api/demo'))
  const request = (files) =>
    post('/api/requests', form({ kind: 'service', serviceId: 'spring' }, files), {
      ...auth(token),
      'Idempotency-Key': crypto.randomUUID(),
    })
  await db.prepare('UPDATE media_budget SET byte_limit=?,write_limit=2').bind(jpg.size).run()
  const pair = await Promise.all([request([jpg]), request([jpg])])
  assert.deepEqual(pair.map((r) => r.status).sort(), [201, 507])
  const budget = () => db.prepare('SELECT * FROM media_budget').first()
  assert.equal((await budget()).bytes_used, jpg.size)
  await db
    .prepare('UPDATE media_budget SET byte_limit=?')
    .bind(10 * jpg.size)
    .run()
  assert.equal((await request([jpg, jpg])).status, 507)
  assert.equal((await request([])).status, 201)
  await db.prepare("UPDATE media_budget SET month='2000-10'").run()
  assert.equal((await request([jpg, jpg])).status, 201)
  assert.equal((await budget()).writes, 2)
  assert.equal((await budget()).bytes_used, jpg.size * 3)
})
