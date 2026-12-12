import assert from 'node:assert/strict'
import test from 'node:test'
import { makeQueuePayload, sendQueue } from '../src/queue.js'

const requestId = 'c566d132-5642-469f-b802-eb97e65d5864'
const request = {
  requestId,
  customer: 'Sam Sample',
  rigTitle: '2023 Grand Design\nImagine 2500RL',
  equipmentNames: ['Furnace', 'Furnace', 'Front AC'],
  services: ['General Repair', 'Solar/Lithium Install'],
  note: 'Private text\nOwner: Mitch\nSee https://example.test/#private',
  photoCount: 2,
  ownerOrigin: 'https://garage.example/old?token=secret#guest',
}
const env = { QUEUE_TOKEN: 'x'.repeat(43), QUEUE_CLIENT_ID: 'sample-id', QUEUE_CLIENT_SECRET: 'sample-secret' }
const payload = makeQueuePayload(request)
const applied = { line: 1, status: 'applied', id: 'C-0042' }

test('one Comm add-row for June, single-line title and next step, protected reference only', () => {
  const { lane, lines } = JSON.parse(payload)
  assert.equal(lane, 'june')
  assert.equal(lines.length, 1)
  const [row] = lines
  assert.equal(row.lane, lane)
  assert.equal(row.from, 'garage')
  assert.equal(row.action, 'add-row')
  assert.equal(row.page, 'Comm board')
  assert.deepEqual(Object.keys(row.fields).sort(), ['Name', 'Next', 'Owner', 'Ref', 'Status'])
  assert.equal(row.fields.Owner, 'June')
  assert.equal(row.fields.Status, 'Open')
  assert.match(row.fields.Name, /RV service.+Sam.+2023 Grand Design Imagine 2500RL/)
  for (const field of [row.fields.Name, row.fields.Next]) assert.match(field, /^[^\r\n]+$/)
  assert.equal(row.fields.Ref, 'https://garage.example/owner?request=' + requestId)
  assert.match(row.body, /QuoteIQ services: General Repair, Solar\/Lithium Install/)
  assert.match(row.body, /Equipment: Furnace, Front AC/)
  assert.match(row.body, /guest note and 2 photos/)
  assert.doesNotMatch(payload, /Sample|Private text|Mitch|example.test|secret|#guest/)
})

test('a maintenance request uses the exact QuoteIQ service even without note or photos', () => {
  const item = { ...request, services: ['Spring Bloom'], note: '', equipmentNames: [], photoCount: 0 }
  const [row] = JSON.parse(makeQueuePayload(item)).lines
  assert.equal(row.body, 'QuoteIQ services: Spring Bloom')
  assert.match(makeQueuePayload({ ...item, photoCount: 1 }), /1 photo"/)
})

test('reject malformed inputs before producing a board row', () => {
  for (const change of [
    { requestId: 'x&y' },
    { services: [] },
    { services: ['General Repair\nOwner: Mitch'] },
    { services: ['Some custom plan'] },
    { scopes: ['Guest note\nOwner: Mitch'] },
    { scopes: ['Unrecognized scope'] },
    { photoCount: 4 },
    { photoCount: -1 },
    { ownerOrigin: 'https://name:password@garage.example' },
    { ownerOrigin: 'http://garage.example' },
    { ownerOrigin: 'javascript:alert(1)' },
  ])
    assert.throws(() => makeQueuePayload({ ...request, ...change }))
})

test('stable request ID and body on retry, server credentials sent to Records only', async () => {
  const calls = []
  const fetcher = async (url, options) => {
    calls.push({ url, ...options })
    return Response.json({ results: [applied] })
  }
  for (let i = 0; i < 2; i++) assert.equal(await sendQueue(env, requestId, payload, fetcher), 'C-0042')
  assert.equal(calls.length, 2)
  for (const call of calls) {
    assert.equal(call.url, 'https://mmrv-records.mmrv-ops-relay.workers.dev/v1/queue')
    assert.equal(call.method, 'POST')
    assert.equal(call.redirect, 'manual')
    assert.equal(call.body, payload)
    const headers = new Headers(call.headers)
    assert.equal(headers.get('Content-Type'), 'application/json')
    assert.equal(headers.get('CF-Access-Client-Id'), env.QUEUE_CLIENT_ID)
    assert.equal(headers.get('CF-Access-Client-Secret'), env.QUEUE_CLIENT_SECRET)
    assert.equal(headers.get('Authorization'), 'Bearer ' + env.QUEUE_TOKEN)
    assert.equal(headers.get('Idempotency-Key'), requestId)
    assert.ok(headers.get('User-Agent'))
  }
})

test('incomplete credentials and invalid keys fail closed before fetch', async () => {
  let sent = false
  const fetcher = async () => {
    sent = true
  }
  for (const key of Object.keys(env)) {
    await assert.rejects(sendQueue({ ...env, [key]: '' }, requestId, payload, fetcher), /credentials/)
  }
  await assert.rejects(sendQueue({ ...env, QUEUE_TOKEN: 'short' }, requestId, payload, fetcher), /credentials/)
  await assert.rejects(sendQueue(env, 'bad', payload, fetcher), /request/)
  assert.equal(sent, false)
})

test('HTTP 200 refusals, wrong receipts, redirects and transport errors never confirm or leak details', async () => {
  const invalid = [
    async () => {
      throw new Error(env.QUEUE_CLIENT_SECRET)
    },
    async () => Response.redirect('https://other.example/'),
    async () => Response.json({ results: [applied] }, { status: 503 }),
    async () => new Response('<html>Access</html>'),
    async () => new Response(' '.repeat(17000) + JSON.stringify({ results: [applied] })),
    ...[
      [],
      [applied, applied],
      [{ ...applied, line: 2 }],
      [{ ...applied, id: 'J-0042' }],
      [{ ...applied, status: 'refused', refusals: [env.QUEUE_CLIENT_SECRET] }],
    ].map((results) => async () => Response.json({ results })),
  ]
  for (const fetcher of invalid) {
    await assert.rejects(sendQueue(env, requestId, payload, fetcher), {
      message: 'Records did not confirm a queue row',
    })
  }
})
