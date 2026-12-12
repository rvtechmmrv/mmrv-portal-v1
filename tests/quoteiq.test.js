import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readQuoteIQ } from '../src/quoteiq.js'

const env = { QUOTEIQ_MCP_URL: 'https://quoteiq.example.test/mcp', QUOTEIQ_TOKEN: 'private-fixture-bearer' }
const mapping = { customerId: 'contact-one', addressId: 'place-one' }
const when = '2026-08-12T16:10:00Z'
const unknown = 'SECRET: do not share'
function record(id, status, changes = {}) {
  const raw = {
    doc_id: id,
    customer_id: mapping.customerId,
    address_id: mapping.addressId,
    customer_address_id: mapping.addressId,
    service_list: [{ service_name: 'AC Clean - 1st', service_description: unknown }, { service_name: unknown }],
    internal_comment: unknown,
    schedule_notes: unknown,
    ...changes,
  }
  return {
    id,
    status,
    dates: { created_at: when, schedule_starts_at: when },
    title: unknown,
    links: { customerId: raw.customer_id },
    amounts: { total: 236.71, paid_amount: 22.22 },
    raw,
  }
}

function fixture() {
  const data = {
    customers_list: [
      {
        id: mapping.customerId,
        raw: {
          doc_id: mapping.customerId,
          first_name: 'Casey',
          last_name: 'Test',
          notes: unknown,
          phone_number: unknown,
          customer_addresses_list: [
            {
              place_id: mapping.addressId,
              rig: { year: 2022, make: 'Grand Design', vin: 'RV-VIN', internalNote: unknown },
            },
            { place_id: 'place-two', rig: { vin: unknown } },
          ],
        },
      },
    ],
    schedules_list: [
      record('scheduled', 'Pending'),
      record('active', 'In Progress'),
      record('done', 'Done', { schedule_invoice_id: 'paid' }),
      record('cancelled', 'Cancelled'),
    ],
    invoices_list: [
      record('paid', 'Paid'),
      record('open', 'Pending', { invoice_number: 321 }),
      record('other', 'Pending', { address_id: 'place-two' }),
    ],
    estimates_list: [
      { ...record('approval', 0, { estimate_no: 'E-535' }), statusLabel: 'Open' },
      { ...record('draft', 0), statusLabel: 'Draft' },
    ],
  }
  const calls = []
  const fetcher = async (url, options) => {
    const request = JSON.parse(options.body)
    assert.equal(String(url), env.QUOTEIQ_MCP_URL)
    assert.equal(options.redirect, 'manual')
    assert.equal(options.method, 'POST')
    const headers = new Headers(options.headers)
    assert.equal(headers.get('authorization'), 'Bearer ' + env.QUOTEIQ_TOKEN)
    const respond = (result) =>
      Response.json({ jsonrpc: '2.0', id: request.id, result }, { headers: { 'mcp-session-id': 'test-session' } })
    if (request.method === 'initialize')
      return respond({ protocolVersion: '2025-06-18', capabilities: { tools: {} } })
    assert.equal(headers.get('mcp-session-id'), 'test-session')
    if (request.method === 'notifications/initialized') return new Response(null, { status: 202 })
    assert.equal(request.method, 'tools/call')
    const { name, arguments: args } = request.params
    assert.ok(Object.hasOwn(data, name))
    calls.push(name)
    if (name === 'customers_list') assert.equal(args.recordId, mapping.customerId)
    else assert.deepEqual(args.fieldEquals, { customer_id: mapping.customerId })
    assert.equal(args.includeRaw, true)
    const all = data[name]
    const more = name === 'invoices_list' && !args.cursor
    const records = more ? all.slice(0, 1) : args.cursor ? all.slice(1) : all
    const result = {
      actionKey: name,
      status: 'executed',
      execution: {
        data: { records, pagination: { hasMore: more, nextCursor: more ? 'next' : null }, truncated: more },
      },
    }
    return respond(
      name === 'schedules_list'
        ? { content: [{ type: 'text', text: JSON.stringify(result) }] }
        : { structuredContent: result }
    )
  }
  return { calls, data, fetcher }
}

test('QuoteIQ reads exact customer, follows the cursor, and projects only this rig’s public fields', async () => {
  const { calls, fetcher } = fixture()
  const snapshot = await readQuoteIQ(env, mapping, fetcher)
  assert.deepEqual(snapshot.profile, { customer: 'Casey Test', make: 'Grand Design', year: 2022, vin: 'RV-VIN' })
  assert.equal(calls.filter((t) => t === 'invoices_list').length, 2)
  assert.deepEqual(snapshot.jobs.map((j) => j.stage).sort(), ['Booked', 'In Progress'])
  assert.equal(snapshot.history.length, 1, 'the linked schedule and paid invoice are one visit')
  assert.equal(snapshot.history[0].date, '2026-08-12')
  assert.match(snapshot.history[0].title, /clean/i)
  const invoice = snapshot.billing.find((b) => b.kind === 'Invoice')
  const estimate = snapshot.billing.find((b) => b.kind === 'Estimate')
  assert.equal(snapshot.billing.length, 2)
  assert.equal(invoice.amountCents, 21449)
  assert.equal(invoice.url, 'https://quoteiq-2.web.app/invoices/open')
  assert.equal(estimate.amountCents, 23671)
  assert.equal(estimate.url, 'https://quoteiq-2.web.app/estimates/approval')
  assert.doesNotMatch(
    JSON.stringify(snapshot),
    /SECRET|contact-one|place-one|private-fixture-bearer|doc_id|schedule_notes|internal_comment/
  )
})

test('QuoteIQ bound records reject foreign, missing or ambiguous identifiers', async () => {
  for (const change of [
    (d) => (d.customers_list[0].id = 'foreign'),
    (d) => (d.customers_list[0].raw.customer_addresses_list = []),
    (d) => d.customers_list[0].raw.customer_addresses_list.push({ place_id: mapping.addressId }),
    (d) => (d.schedules_list[0].raw.customer_id = 'foreign'),
    (d) => (d.invoices_list[1].raw.doc_id = 'foreign'),
  ]) {
    const { data, fetcher } = fixture()
    change(data)
    await assert.rejects(readQuoteIQ(env, mapping, fetcher))
  }
})

test('QuoteIQ excludes unassigned documents, hidden financial records and free text from history', async () => {
  const { data, fetcher } = fixture()
  data.customers_list[0].raw.customer_addresses_list[0].rig = undefined
  data.invoices_list = [
    record('detached', 'Pending', { address_id: '' }),
    record('void', 'Void'),
    record('paid', 'Paid', { service_list: [] }),
  ]
  data.schedules_list = [
    record('visit', 'Done', { schedule_notes: unknown, service_list: [] }),
    record('other', 'Pending', { customer_address_id: 'place-two' }),
  ]
  data.estimates_list = [
    { ...record('archived', 4), statusLabel: 'Archived' },
    { ...record('converted', 0, { invoice_status: true }), statusLabel: 'Open' },
  ]
  const snapshot = await readQuoteIQ(env, mapping, fetcher)
  assert.deepEqual(snapshot.profile, { customer: 'Casey Test' })
  assert.equal(snapshot.history.length, 2)
  assert.deepEqual(snapshot.billing, [])
  assert.deepEqual(snapshot.jobs, [])
  assert.doesNotMatch(JSON.stringify(snapshot), /SECRET|236\.71|21449/)
})

test('QuoteIQ failures never return partial data, reflect credentials or follow redirects', async () => {
  const { fetcher } = fixture()
  for (const response of [
    Response.redirect('https://other.example.test'),
    new Response(unknown, { status: 500 }),
    Response.json({ error: unknown }),
  ]) {
    await assert.rejects(
      readQuoteIQ(env, mapping, async () => response),
      (e) => !/SECRET|private-fixture/.test(String(e))
    )
  }
  await assert.rejects(readQuoteIQ({ ...env, QUOTEIQ_MCP_URL: 'http://example.test' }, mapping, fetcher))
  await assert.rejects(readQuoteIQ(env, { customerId: mapping.customerId }, fetcher))
})

test('QuoteIQ streamable HTTP supports JSON and server-sent events with notifications', async () => {
  const { fetcher } = fixture()
  const events = async (...args) => {
    const original = await fetcher(...args)
    if (original.status === 202) return original
    const stream = [
      ': heartbeat',
      '',
      'event: message',
      'data: {"jsonrpc":"2.0","method":"notifications/message"}',
      '',
      'event: message',
      'data: ' + (await original.text()),
      '',
      '',
    ].join('\r\n')
    return new Response(stream, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'mcp-session-id': 'test-session' },
    })
  }
  const result = await readQuoteIQ(env, mapping, events)
  assert.equal(result.billing.length, 2)
})

test('QuoteIQ invalid pages and inconsistent protocol replies fail closed', async () => {
  for (const change of [
    (obj) => (obj.result.structuredContent.execution.data.pagination.nextCursor = null),
    (obj) => (obj.result.structuredContent.execution.data.pagination.hasMore = false),
    (obj) => (obj.result.structuredContent.status = 'pending_approval'),
    (obj) => (obj.id = 0),
    (obj) => (obj.jsonrpc = '1.0'),
  ]) {
    const { fetcher } = fixture()
    const tamper = async (...args) => {
      const r = await fetcher(...args)
      const msg = JSON.parse(args[1].body)
      if (msg.params?.name !== 'invoices_list') return r
      const body = await r.json()
      change(body)
      return Response.json(body)
    }
    await assert.rejects(readQuoteIQ(env, mapping, tamper))
  }
})

test('QuoteIQ excludes addresses belonging to a second rig, even for the same service name', async () => {
  const { data, fetcher } = fixture()
  data.schedules_list = [record('unbound', 'Pending', { customer_address_id: null })]
  data.estimates_list = [{ ...record('other-estimate', 0, { address_id: 'place-two' }), statusLabel: 'Open' }]
  data.invoices_list = [
    record('missing', 'Pending', { address_id: null }),
    record('other-invoice', 'Paid', { address_id: 'place-two' }),
  ]
  const snapshot = await readQuoteIQ(env, mapping, fetcher)
  assert.deepEqual(snapshot.jobs, [])
  assert.deepEqual(snapshot.history, [])
  assert.deepEqual(snapshot.billing, [])
})

test('the most recent completed visit finishes the stepper before moving to history only', async () => {
  const { data, fetcher } = fixture()
  const visit = record('just-done', 'Done')
  visit.dates.schedule_starts_at = new Date(Date.now() - 3600000).toISOString()
  data.schedules_list = [visit, record('old', 'Done')]
  const snapshot = await readQuoteIQ(env, mapping, fetcher)
  assert.equal(snapshot.history.length, 3)
  assert.deepEqual(
    snapshot.jobs.map((j) => j.stage),
    ['Complete']
  )
  assert.equal(snapshot.jobs[0].id, snapshot.history[0].id)
  data.schedules_list.push(record('booked', 'Pending'))
  assert.deepEqual(
    (await readQuoteIQ(env, mapping, fetcher)).jobs.map((j) => j.stage),
    ['Booked']
  )
  visit.dates.schedule_starts_at = new Date(Date.now() - 3 * 86400000).toISOString()
  data.schedules_list = [visit]
  assert.deepEqual((await readQuoteIQ(env, mapping, fetcher)).jobs, [])
})
