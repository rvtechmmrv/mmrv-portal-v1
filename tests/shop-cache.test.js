import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSnapshots, publishShopCache } from '../scripts/shop-cache.js'

const updated = '2026-12-11T10:15:00-06:00'
const source = {
  revision: 42,
  event_id: 'demo42',
  as_of_ct: updated,
  rows: [
    {
      job_ref: 'desk:22',
      job_date: '2026-12-14',
      window: null,
      state: 'scheduled',
      updated_ct: updated,
      guest_label: 'PRIVATE',
      place_label: 'PRIVATE',
      services: 'PRIVATE',
      cost: 12345,
    },
    { job_ref: 'desk:23', state: 'done', updated_ct: updated, guest_label: 'PRIVATE' },
    { job_ref: 'desk:24', state: 'scheduled', updated_ct: updated, guest_label: 'PRIVATE' },
  ],
}
const job = { job_ref: 'desk:22', id: 'roof', title: 'Roof seal check' }
const bill = {
  kind: 'Invoice',
  id: 'invoice-1',
  title: 'Roof seal check',
  amountCents: 7500,
  date: '2026-12-11',
  url: 'https://quoteiq-2.web.app/invoices/Sample_1',
}
const a = { rigId: 'rig-a', jobs: [job], billing: [bill] }
const b = { rigId: 'rig-b', jobs: [{ job_ref: 'desk:23', id: 'ac', title: 'AC check' }], billing: [] }
const env = { PORTAL_ORIGIN: 'https://garage.example', FEED_TOKEN: 'x'.repeat(43) }

test('explicit rig and job mappings publish only curated fields and the correct bill', () => {
  const [one, two] = buildSnapshots(source, [a, b])
  assert.deepEqual(one, {
    rigId: 'rig-a',
    revision: 42,
    asOf: updated,
    billing: [bill],
    jobs: [{ id: 'roof', title: job.title, stage: 'Booked', dates: [], detail: '', updated }],
  })
  assert.equal(two.jobs.length, 1)
  assert.equal(two.jobs[0].title, 'AC check')
  assert.equal(two.jobs[0].stage, 'Complete')
  assert.deepEqual(two.billing, [])
  assert.doesNotMatch(JSON.stringify([one, two]), /desk:|PRIVATE|cost|12345/)
})

test('supplemental milestones apply while scheduled, started work takes precedence and cancellations clear jobs', () => {
  for (const milestone of ['Parts Ordered', 'Ready to Schedule']) {
    const rigs = [{ ...a, jobs: [{ ...job, milestone, dates: ['2026-12-10'] }], billing: [] }]
    for (const [state, stage] of [
      ['scheduled', milestone],
      ['on_way', 'In Progress'],
      ['on_site', 'In Progress'],
      ['done', 'Complete'],
    ]) {
      const [snapshot] = buildSnapshots({ ...source, rows: [{ ...source.rows[0], state }] }, rigs)
      assert.equal(snapshot.jobs[0].stage, stage)
      assert.deepEqual(snapshot.jobs[0].dates, ['2026-12-10'])
    }
    const [cleared] = buildSnapshots({ ...source, rows: [{ ...source.rows[0], state: 'cancelled' }] }, rigs)
    assert.deepEqual(cleared.jobs, [])
    assert.deepEqual(cleared.billing, [])
  }
})

test('stale, missing, ambiguous or unsafe inputs fail before any rig is published', async () => {
  let sends = 0
  const send = async () => {
    sends++
  }
  for (const [feed, rigs] of [
    [{ ...source, stale: true }, [a]],
    [{ ...source, rows: [] }, [a]],
    [{ ...source, rows: [...source.rows, ...source.rows] }, [a]],
    [source, [a, a]],
    [source, [a, { ...b, jobs: [job] }]],
    [source, [a, { ...b, billing: [bill] }]],
    [source, [a, { ...b, billing: [{ ...bill, url: 'https://elsewhere.example' }] }]],
    [source, [a, { ...b, billing: [{ ...bill, cost: 1 }] }]],
    [source, [{ ...a, jobs: [{ ...job, privateNote: 'secret' }] }]],
    [source, [{ ...a, billing: undefined }]],
  ])
    await assert.rejects(publishShopCache(env, feed, rigs, send))
  for (const change of [
    { PORTAL_ORIGIN: 'http://garage.example' },
    { PORTAL_ORIGIN: 'https://garage.example/secret' },
    { FEED_TOKEN: '' },
  ]) {
    await assert.rejects(publishShopCache({ ...env, ...change }, source, [a], send))
  }
  assert.equal(sends, 0)
})

test('one authenticated POST per rig, no redirect, unchanged revisions reported and failures surfaced', async () => {
  const sent = []
  const send = async (url, options) => {
    assert.equal(url, 'https://garage.example/api/cache')
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer ' + env.FEED_TOKEN)
    sent.push(JSON.parse(options.body))
    return Response.json({ updated: sent.length === 1 })
  }
  assert.deepEqual(await publishShopCache(env, source, [a, b], send), [
    { rigId: a.rigId, updated: true },
    { rigId: b.rigId, updated: false },
  ])
  assert.deepEqual(sent, buildSnapshots(source, [a, b]))
  await assert.rejects(
    publishShopCache(env, source, [a], async () => new Response('', { status: 403 })),
    /403/
  )
  await assert.rejects(publishShopCache(env, source, [a], async () => Response.json({})))
})
