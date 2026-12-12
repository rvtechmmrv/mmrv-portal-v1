// Import in the trusted cache publisher. Never run this in a guest browser.
import { z } from 'zod'
import { feed, safeBill } from '../src/garage.js'

const ref = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/)
const desk = z.object({
  revision: feed.shape.revision,
  as_of_ct: feed.shape.asOf,
  stale: z.literal(false).optional(),
  rows: z
    .array(
      z.object({
        job_ref: ref,
        updated_ct: feed.shape.asOf,
        state: z.enum(['scheduled', 'on_way', 'on_site', 'done', 'cancelled']),
      })
    )
    .max(500),
})
const publicJob = feed.shape.jobs.element
  .omit({ stage: true, updated: true })
  .partial({ detail: true, dates: true })
  .extend({ job_ref: ref, milestone: z.enum(['Parts Ordered', 'Ready to Schedule']).optional() })
const mapping = z.array(
  z.strictObject({
    rigId: feed.shape.rigId,
    jobs: z.array(publicJob),
    billing: feed.shape.billing,
  })
)

function unique(keys) {
  if (new Set(keys).size !== keys.length) throw new Error('Duplicate cache mapping')
}

export function buildSnapshots(source, rigs) {
  const { rows, revision, as_of_ct: asOf } = desk.parse(source)
  const targets = mapping.parse(rigs)
  unique(rows.map((row) => row.job_ref))
  unique(targets.map((r) => r.rigId))
  unique(targets.flatMap((r) => r.jobs.map((j) => j.job_ref)))
  unique(targets.flatMap((r) => r.billing.map((b) => b.url)))
  const byRef = new Map(rows.map((row) => [row.job_ref, row]))
  return targets.map(({ rigId, jobs, billing }) => {
    unique(jobs.map((j) => j.id))
    unique(billing.map((b) => b.id))
    if (!billing.every(safeBill)) throw new Error('Invalid QuoteIQ guest link')
    const active = []
    for (const { job_ref, id, title, detail = '', dates = [], milestone } of jobs) {
      const row = byRef.get(job_ref)
      // Missing from a rolling feed does not mean cancelled.
      if (!row) throw new Error('Mapped job absent from Desk feed')
      if (row.state === 'cancelled') continue
      const stage =
        row.state === 'scheduled' ? milestone || 'Booked' : row.state === 'done' ? 'Complete' : 'In Progress'
      active.push({ id, title, detail, dates, stage, updated: row.updated_ct })
    }
    return feed.parse({ rigId, revision, asOf, jobs: active, billing })
  })
}

export async function publishShopCache(env, source, rigs, fetcher = fetch) {
  const origin = new URL(env.PORTAL_ORIGIN)
  if (origin.protocol !== 'https:' || origin.origin !== env.PORTAL_ORIGIN || !/^[\w-]{43,}$/.test(env.FEED_TOKEN)) {
    throw new Error('Invalid cache publisher configuration')
  }
  const results = []
  for (const snapshot of buildSnapshots(source, rigs)) {
    const response = await fetcher(origin.origin + '/api/cache', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + env.FEED_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    })
    if (response.status !== 200) throw new Error('Garage cache returned HTTP ' + response.status)
    const { updated } = z.object({ updated: z.boolean() }).parse(await response.json())
    results.push({ rigId: snapshot.rigId, updated })
  }
  return results
}
