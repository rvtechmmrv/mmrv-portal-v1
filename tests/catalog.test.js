import assert from 'node:assert/strict'
import test from 'node:test'
import { startLocal } from '../scripts/local.js'

test('requests validate against canonical service IDs before writing to D1 or the queue', async (t) => {
  const app = await startLocal()
  t.after(() => app.dispose())
  const origin = 'https://garage.test'
  const { token } = await (await app.dispatchFetch(origin + '/api/demo')).json()
  const db = await app.getD1Database('DB')
  const key = crypto.randomUUID()
  async function send(services, items = [], kind = 'service') {
    const data = new FormData()
    data.set('kind', kind)
    for (const service of services) data.append('serviceId', service)
    for (const id of items) data.append('equipmentId', id)
    const body = new Request(origin, { method: 'POST', body: data })
    return app.dispatchFetch(origin + '/api/requests', {
      method: 'POST',
      headers: {
        'Content-Type': body.headers.get('Content-Type'),
        Origin: origin,
        'Idempotency-Key': key,
        Authorization: 'Bearer ' + token,
      },
      body: await body.arrayBuffer(),
    })
  }
  for (const invalid of [
    [[], ['ac-front'], 'seasonal'],
    [['toString'], ['ac-front']],
    [['General Repair'], ['ac-front']],
    [['ac-first', 'bad'], ['ac-front']],
    [['ac-first'], ['ac-rear']],
    [[], []],
  ])
    assert.equal((await send(...invalid)).status, 400, JSON.stringify(invalid))
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM requests').first()).n, 0)
  const services = ['ac-first', 'ac-extra', 'roof', 'ac-replace', 'solar-install', 'ac-extra', 'solar-repair']
  const items = ['ac-front', 'water-main']
  assert.equal((await send(services, items)).status, 201)
  assert.equal((await send(services, items)).status, 200)
  const { results } = await db.prepare('SELECT services,payload FROM requests').all()
  assert.equal(results.length, 1)
  const names = JSON.parse(results[0].services)
  assert.deepEqual(names, [
    'AC Clean - 1st',
    'AC Clean - add. units',
    'Lap Sealant Service',
    'AC Replacement',
    'Solar/Lithium Install',
    'General Repair',
  ])
  const { lane, lines } = JSON.parse(results[0].payload)
  assert.equal(lane, 'june')
  assert.equal(lines.length, 1)
  assert.ok(lines[0].body.includes('QuoteIQ services: ' + names.join(', ')))
  assert.match(lines[0].body, /Solar \/ Lithium/)
  assert.match(lines[0].body, /Air conditioner/)
})

test('the catalog keeps hourly labor and flat-rate member discounts separate', async () => {
  const { labor, maintenance, installs } = await import('../src/catalog.js')
  assert.equal(labor(null), 150)
  assert.equal(labor({ enabled: true }), 135)
  assert.equal(labor({ enabled: true, var: true }), 127.5)
  assert.equal(labor({ enabled: false, var: true }), 127.5)
  assert.deepEqual(
    maintenance.flatMap((group) => group.options.map((o) => [o.id, o.price, o.member])),
    [
      ['ac-first', 175, 140],
      ['ac-extra', 75, 25],
      ['water-flush', 175, undefined],
      ['water-inspect', 125, 100],
      ['water-decalc', 225, undefined],
      ['roof', 25, undefined],
      ['jetting', 175, undefined],
      ['winter', 275, 250],
      ['spring', 325, 300],
      ['refresh', 675, undefined],
    ]
  )
  assert.deepEqual(
    installs.map((o) => [o.id, o.name, o.price]),
    [
      ['ac-replace', 'AC Replacement', 375],
      ['awning-replace', 'Awning Replacement (Fabric Only)', 175],
      ['solar-install', 'Solar/Lithium Install', undefined],
      ['general-install', 'General Install', undefined],
    ]
  )
})

test('every maintenance and install choice maps to a known QuoteIQ name, including the narrower heater scope', async () => {
  const { catalog, maintenance, installs, selection } = await import('../src/catalog.js')
  const requested = [...maintenance.flatMap((group) => group.options), ...installs].map((o) => o.id)
  const mapped = selection([...requested, 'other', 'solar-repair', 'other'], ['appliance'])
  assert.deepEqual(mapped.services, [
    'AC Clean - 1st',
    'AC Clean - add. units',
    'Water Heater Flush',
    'Water Heater De-calcify',
    'Lap Sealant Service',
    'Tank Jetting',
    'Winterization',
    'Spring Bloom',
    'Market-Ready Package',
    'AC Replacement',
    'Awning Replacement (Fabric Only)',
    'Solar/Lithium Install',
    'General Install',
    'General Repair',
  ])
  assert.deepEqual(
    catalog.map((o) => o.name),
    mapped.services
  )
  assert.deepEqual(selection(['water-inspect'], []), {
    services: ['Water Heater Flush'],
    scopes: ['Water Heater Drain & Inspect'],
  })
  assert.deepEqual(selection(['other', 'other'], []), {
    services: ['General Repair'],
    scopes: ['Something else'],
  })
  assert.deepEqual(selection([], ['ac-front', 'ac-rear']), {
    services: ['General Repair'],
    scopes: [],
  })
})

test('general repair chips are available before the shop adds any equipment', async () => {
  const { selection, topics } = await import('../src/catalog.js')
  const labels = [
    'Air conditioner',
    'Refrigerator',
    'Water heater',
    'Furnace',
    'Power converter',
    'Power awning',
    'Stabilizer jacks',
    'Solar / Lithium',
    'Something else',
  ]
  assert.deepEqual(
    topics.map((o) => o.label),
    labels
  )
  assert.deepEqual(
    selection(
      topics.map((o) => o.id),
      []
    ),
    { services: ['General Repair'], scopes: labels }
  )
})
