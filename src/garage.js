import { z } from 'zod'
import { digest, HttpError, invalid, json, magic, missing, random } from './access.js'

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/)
const text = z.string().trim().max(120)
const name = text.min(1)
const line = z.string().trim().max(300)
const date = z.iso.date().or(z.literal(''))
const appliance = z.object({
  id,
  name,
  category: z.enum(['ac', 'furnace', 'fridge', 'water', 'power', 'awning', 'solar', 'leveling', 'other']),
  brand: text,
  model: text,
  serial: text,
  installed: date,
  warranty: date,
})
// The same allowlists run on D1 reads. Neither nested additions nor new DB
// columns can leak via an object spread. Photo links come only from media rows.
export const profile = z.object({
  customer: name,
  year: z.number().int().min(1900).max(2100),
  make: name,
  model: name,
  type: text,
  vin: text,
  roof: line,
  battery: line,
  solar: line,
  membership: z.object({ enabled: z.boolean(), var: z.boolean().default(false) }),
  equipment: z
    .array(appliance)
    .max(40)
    .refine((a) => new Set(a.map((e) => e.id)).size === a.length),
})
export const documentKind = z.enum(['Inspection report', 'Solar diagram', 'Service report'])
const stages = ['Booked', 'Parts Ordered', 'Ready to Schedule', 'In Progress', 'Complete']
const job = z.object({
  id,
  title: name,
  stage: z.enum(stages),
  updated: z.iso.datetime({ offset: true }),
  detail: z.string().trim().max(600),
  dates: z.array(date).max(5),
})
const bill = z.object({
  id,
  kind: z.enum(['Invoice', 'Estimate']),
  amountCents: z.number().int().min(0).max(1e10),
  date: z.iso.date(),
  title: name,
  url: z.string().max(512),
})
const jobs = z.array(job).max(12)
const billing = z.array(bill).max(12)
export const feed = z.strictObject({
  rigId: id,
  revision: z.number().int().positive(),
  asOf: z.iso.datetime({ offset: true }),
  jobs: z.array(job.strict()).max(12),
  billing: z.array(bill.strict()).max(12),
})
export function safeBill(b) {
  const route = b.kind === 'Invoice' ? 'invoices' : 'estimates'
  const prefix = 'https://quoteiq-2.web.app/' + route + '/'
  return b.url.startsWith(prefix) && /^[a-zA-Z0-9_-]+$/.test(b.url.slice(prefix.length))
}

export async function cacheFeed(env, body) {
  const { rigId, revision, asOf, jobs, billing } = feed.parse(body)
  if (billing.some((b) => !safeBill(b))) invalid('Use a QuoteIQ guest invoice or estimate link.')
  if (!(await env.DB.prepare('SELECT id FROM rigs WHERE id=?').bind(rigId).first())) missing()
  const result = await env.DB.prepare(
    'INSERT INTO work_cache(rig_id,revision,as_of,jobs,billing) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS (SELECT 1 FROM quoteiq_links WHERE rig_id=?1) ' +
      'ON CONFLICT(rig_id) DO UPDATE SET revision=excluded.revision, as_of=excluded.as_of, jobs=excluded.jobs, billing=excluded.billing ' +
      'WHERE excluded.revision>work_cache.revision'
  )
    .bind(rigId, revision, asOf, JSON.stringify(jobs), JSON.stringify(billing))
    .run()
  return json({ updated: result.meta.changes === 1 })
}

export async function saveRig(env, data, rotate = false) {
  const key = data.id ? id.parse(data.id) : crypto.randomUUID()
  const { DB } = env
  if (data.id && !(await DB.prepare('SELECT id FROM rigs WHERE id=?').bind(key).first())) missing()
  if (!data.id || rotate) {
    if (rotate && !data.id) invalid()
    const nonce = random()
    const hash = await digest(await magic(env.GARAGE_KEY, key, nonce))
    if (rotate) await DB.prepare('UPDATE rigs SET nonce=?,guest_hash=? WHERE id=?').bind(nonce, hash, key).run()
    else
      await DB.prepare('INSERT INTO rigs(id,nonce,guest_hash,profile) VALUES (?,?,?,?)')
        .bind(key, nonce, hash, JSON.stringify(profile.parse(data)))
        .run()
  } else {
    const p = profile.parse(data)
    const current = await DB.prepare(
      'SELECT r.profile, q.source_profile FROM rigs r LEFT JOIN quoteiq_links q ON r.id=q.rig_id WHERE r.id=?'
    )
      .bind(key)
      .first()
    // The original sticker grants access to this rig, even before linking.
    const before = JSON.parse(current.profile)
    if (before.customer !== p.customer || (before.vin && before.vin !== p.vin))
      throw new HttpError(
        409,
        'Create a new garage for a different guest or VIN. This sticker stays with the original garage.'
      )
    if (current.source_profile) {
      Object.assign(
        p,
        profile
          .partial()
          .pick({
            customer: true,
            year: true,
            make: true,
            model: true,
            vin: true,
            type: true,
            roof: true,
            battery: true,
            solar: true,
          })
          .parse(JSON.parse(current.source_profile))
      )
    }
    const [saved] = await DB.batch([
      DB.prepare(
        'UPDATE rigs SET profile=? WHERE id=? AND profile=? AND (SELECT source_profile FROM quoteiq_links WHERE rig_id=rigs.id) IS ?'
      ).bind(JSON.stringify(p), key, current.profile, current.source_profile),
      DB.prepare(
        "UPDATE media SET active=0 WHERE rig_id=? AND changes()>0 AND purpose='plate' AND parent NOT IN (SELECT value FROM json_each(?))"
      ).bind(key, JSON.stringify(p.equipment.map((e) => e.id))),
    ])
    if (!saved.meta.changes) throw new HttpError(409, 'The garage changed. Sync and try again.')
  }
  return key
}

// A guest query always scopes every table to the ID derived from the bearer.
// Use a fixed number of batched statements for the owner snapshot too.
export async function cards(env, { guest, ownerId, demo = false } = {}) {
  const filter = guest?.id || ownerId
  const select = (fields, table, column = 'rig_id', order = '') => {
    const s = env.DB.prepare(
      'SELECT ' + fields + ' FROM ' + table + (filter ? ' WHERE ' + column + '=?' : '') + order
    )
    return filter ? s.bind(filter) : s
  }
  const statements = [
    select('id,profile,' + (guest ? 'guest_hash' : 'nonce'), 'rigs', 'id'),
    select('rig_id,as_of,jobs,billing', 'work_cache'),
    select('rig_id,id,title,date,summary', 'garage_history', 'rig_id', ' ORDER BY date DESC'),
    select('rig_id,id,purpose,parent,title,kind,date', 'garage_media', 'rig_id', ' ORDER BY date DESC'),
  ]
  if (!guest)
    statements.push(
      select(
        'rig_id,id,kind,note,equipment,created,photos,state,services,scopes',
        'requests',
        'rig_id',
        ' ORDER BY created DESC'
      ),
      select('rig_id, customer_id AS customerId, address_id AS addressId, synced_at AS syncedAt', 'quoteiq_links')
    )
  const [rigs, work, history, files, requests, links] = await env.DB.batch(statements)
  if (guest && rigs.results[0]?.guest_hash !== guest.guest_hash) missing()
  const byRig = (rows) => Object.groupBy(rows.results, (row) => row.rig_id)
  const caches = byRig(work),
    events = byRig(history),
    media = byRig(files)
  const inbox = !guest && byRig(requests)
  const sources = !guest && byRig(links)
  return Promise.all(
    rigs.results.map(async (r) => {
      const p = profile.parse(JSON.parse(r.profile))
      const w = caches[r.id]?.[0]
      const assets = media[r.id] || []
      const equipment = p.equipment.map((e) => ({
        ...e,
        photoId: assets.find((m) => m.purpose === 'plate' && m.parent === e.id)?.id,
      }))
      const card = {
        ...p,
        equipment,
        membership: guest && !p.membership.enabled && !p.membership.var ? null : p.membership,
        history: (events[r.id] || []).map(({ id, title, date, summary }) => ({ id, title, date, summary })),
        documents: assets
          .filter((m) => m.purpose === 'document')
          .map(({ id, title, date, kind, parent }) => ({ id, title, date, kind, historyId: parent })),
        jobs: w ? jobs.parse(JSON.parse(w.jobs)) : [],
        billing: w
          ? billing.parse(JSON.parse(w.billing)).map((b) => ({ ...b, url: safeBill(b) ? b.url : null }))
          : [],
        asOf: w?.as_of || null,
      }
      if (guest) return { ...card, demo }
      const source = sources[r.id]?.[0]
      return {
        ...card,
        quoteiq: source
          ? { customerId: source.customerId, addressId: source.addressId, syncedAt: source.syncedAt }
          : null,
        id: r.id,
        magicLink: env.PORTAL_ORIGIN + '/#key=' + (await magic(env.GARAGE_KEY, r.id, r.nonce)),
        requests: (inbox[r.id] || []).map((q) => ({
          id: q.id,
          kind: q.kind,
          note: q.note,
          equipmentIds: JSON.parse(q.equipment),
          services: JSON.parse(q.services),
          scopes: JSON.parse(q.scopes),
          created: new Date(q.created).toISOString(),
          photoIds: JSON.parse(q.photos),
          state: q.state,
        })),
      }
    })
  )
}
