import { z } from 'zod'
import { HttpError, missing } from './access.js'
import { feed, id, profile } from './garage.js'
import { readQuoteIQ } from './quoteiq.js'

const externalId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const link = z.strictObject({ id, customerId: externalId, addressId: externalId })
const interval = 5 * 60 * 1000
const configured = (env) => env.QUOTEIQ_TOKEN && env.QUOTEIQ_MCP_URL
const normalized = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase()

async function pull(env, mapping, lease) {
  const db = env.DB
  const { id, customerId, addressId } = mapping
  const rig = await db.prepare('SELECT profile FROM rigs WHERE id=?').bind(id).first()
  if (!rig) missing()
  const local = profile.parse(JSON.parse(rig.profile))
  const data = await readQuoteIQ(env, mapping).catch(() => {
    throw new HttpError(502, 'Could not verify this QuoteIQ customer and service address.')
  })
  const remote = data.profile
  const compareVin = local.vin && remote.vin
  if (
    (compareVin && normalized(local.vin) !== normalized(remote.vin)) ||
    normalized(local.customer) !== normalized(remote.customer)
  ) {
    throw new HttpError(409, 'Check the guest name and VIN against QuoteIQ before linking this rig.')
  }
  const merged = profile.parse({ ...local, ...remote })
  const now = Date.now(),
    asOf = new Date(now).toISOString()
  const { jobs, billing } = feed.parse({ rigId: id, revision: now, asOf, jobs: data.jobs, billing: data.billing })

  // Each snapshot has a new write key. A lost lease or concurrent profile
  // change makes all three statements no-ops in the same D1 transaction.
  const key = crypto.randomUUID()
  const values = [
    id,
    key,
    customerId,
    addressId,
    asOf,
    now + interval,
    JSON.stringify(remote),
    JSON.stringify(data.history),
    rig.profile,
  ]
  const unchanged = 'EXISTS (SELECT 1 FROM rigs WHERE id=?1 AND profile=?9)'
  const acquire = lease
    ? db
        .prepare(
          'UPDATE quoteiq_links SET write_key=?2,synced_at=?5,next_attempt=?6,source_profile=?7,history_json=?8 ' +
            'WHERE rig_id=?1 AND write_key=?10 AND customer_id=?3 AND address_id=?4 AND ' +
            unchanged
        )
        .bind(...values, lease)
    : db
        .prepare(
          'INSERT INTO quoteiq_links(rig_id,write_key,customer_id,address_id,synced_at,next_attempt,source_profile,history_json) ' +
            'SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE ' +
            unchanged +
            ' ON CONFLICT DO NOTHING'
        )
        .bind(...values)
  const acquired = 'EXISTS (SELECT 1 FROM quoteiq_links WHERE rig_id=?1 AND write_key=?2)'
  const [result] = await db.batch([
    acquire,
    db.prepare('UPDATE rigs SET profile=?3 WHERE id=?1 AND ' + acquired).bind(id, key, JSON.stringify(merged)),
    db
      .prepare(
        'INSERT INTO work_cache(rig_id,revision,as_of,jobs,billing) SELECT ?1,?3,?4,?5,?6 WHERE ' +
          acquired +
          ' ON CONFLICT(rig_id) DO UPDATE SET revision=excluded.revision,as_of=excluded.as_of,jobs=excluded.jobs,billing=excluded.billing'
      )
      .bind(id, key, now, asOf, JSON.stringify(jobs), JSON.stringify(billing)),
  ])
  if (!result.meta.changes) throw new HttpError(409, 'The garage changed. Sync and try again.')
  return id
}

export async function linkQuoteIQ(env, body) {
  const mapping = link.parse(body)
  if (!configured(env)) throw new HttpError(503, 'QuoteIQ is not connected yet.')
  const existing = await env.DB.prepare(
    'SELECT 1 FROM quoteiq_links WHERE rig_id=? OR (customer_id=? AND address_id=?)'
  )
    .bind(mapping.id, mapping.customerId, mapping.addressId)
    .first()
  if (existing) throw new HttpError(409, 'This rig or QuoteIQ address is already linked.')
  return pull(env, mapping)
}

export async function syncDue(env) {
  if (!configured(env)) return
  const now = Date.now(),
    lease = crypto.randomUUID()
  const mapping = await env.DB.prepare(
    'UPDATE quoteiq_links SET next_attempt=?1,write_key=?2 ' +
      'WHERE rig_id=(SELECT rig_id FROM quoteiq_links WHERE next_attempt<=?3 ORDER BY next_attempt,rig_id LIMIT 1) ' +
      'RETURNING rig_id AS id,customer_id AS customerId,address_id AS addressId'
  )
    .bind(now + interval, lease, now)
    .first()
  if (!mapping) return
  try {
    await pull(env, mapping, lease)
  } catch {
    // Leave the last complete snapshot intact and retry after the lease.
    console.warn(JSON.stringify({ event: 'quoteiq_sync_failed' }))
  }
}
