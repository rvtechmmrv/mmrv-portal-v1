import { z } from 'zod'
import { selection } from './catalog.js'
import { HttpError, invalid, json } from './access.js'
import { id, profile } from './garage.js'
import { checkFile, objectKey, parseBody, requestKey, reserveMedia } from './media.js'
import { makeQueuePayload, sendQueue } from './queue.js'

const minute = 60000
// Lease rows atomically before contacting Records. Never replay a possibly
// successful write beyond its seven-day idempotency window.
async function deliver(env, key, simulate) {
  const now = Date.now()
  const row = await env.DB.prepare(
    "UPDATE requests SET next_attempt=? WHERE id=? AND state='pending' AND next_attempt<=? RETURNING payload,created"
  )
    .bind(now + 10 * minute, key, now)
    .first()
  if (!row) return
  if (row.created < now - 6 * 86400000) {
    await env.DB.prepare("UPDATE requests SET state='review' WHERE id=?").bind(key).run()
    return
  }
  try {
    const receipt = simulate ? 'demo' : await sendQueue(env, key, row.payload)
    await env.DB.prepare("UPDATE requests SET state='sent', receipt=? WHERE id=?").bind(receipt, key).run()
    return true
  } catch {
    console.warn(JSON.stringify({ event: 'garage_queue_retry' }))
  }
}
export async function retry(env) {
  const { results } = await env.DB.prepare(
    "SELECT id FROM requests WHERE state='pending' AND next_attempt<=? ORDER BY next_attempt LIMIT 8"
  )
    .bind(Date.now())
    .all()
  for (const row of results) await deliver(env, row.id, false)
}

export async function submit(request, env, guest, demo) {
  const rig = guest.id,
    key = requestKey(request),
    db = env.DB
  const existing = () =>
    db.prepare('SELECT id,state FROM requests WHERE rig_id=? AND client_key=?').bind(rig, key).first()
  const found = await existing()
  if (found) return json(found)
  const count = await db
    .prepare('SELECT COUNT(*) as n FROM requests WHERE rig_id=? AND created>?')
    .bind(rig, Date.now() - 60 * minute)
    .first()
  if (count.n >= 5) throw new HttpError(429, 'Several requests are already in. Please try again in an hour.')
  const form = await parseBody(request, 16 * 1024 * 1024)
  const kind = z.literal('service').parse(form.get('kind'))
  const serviceIds = z.array(id).max(32).parse(form.getAll('serviceId'))
  const note = z
    .string()
    .trim()
    .max(1200)
    .parse(form.get('note') || '')
  const items = z
    .array(id)
    .max(40)
    .parse([...new Set(form.getAll('equipmentId'))])
  const files = form.getAll('photo')
  if (files.length > 3) invalid('Attach up to three photos.')
  const p = profile.parse(JSON.parse(guest.profile))
  const selected = p.equipment.filter((e) => items.includes(e.id))
  if (selected.length !== items.length) invalid()
  const mapped = selection(serviceIds, items)
  if (!mapped) invalid('Choose a service or an appliance.')
  await Promise.all(files.map((file) => checkFile(file)))
  const requestId = crypto.randomUUID(),
    photos = files.map(() => crypto.randomUUID())
  const payload = makeQueuePayload({
    requestId,
    customer: p.customer,
    rigTitle: [p.year, p.make, p.model].join(' '),
    equipmentNames: selected.map((e) => e.name),
    ...mapped,
    note,
    photoCount: files.length,
    ownerOrigin: env.PORTAL_ORIGIN,
  })
  const now = Date.now()
  // Enforce the per-rig hourly cap in the same SQL statement as insertion.
  const insert = db
    .prepare(
      'INSERT INTO requests(id,rig_id,client_key,kind,note,equipment,photos,created,payload,services,scopes) ' +
        'SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM requests WHERE rig_id=? AND created>?)<5'
    )
    .bind(
      requestId,
      rig,
      key,
      kind,
      note,
      JSON.stringify(items),
      JSON.stringify(photos),
      now,
      payload,
      JSON.stringify(mapped.services),
      JSON.stringify(mapped.scopes),
      rig,
      now - 60 * minute
    )
  const keys = photos.map((photo) => objectKey(rig, photo))
  await reserveMedia(db, files)
  const uploads = await Promise.allSettled(files.map((f, i) => env.MEDIA.put(keys[i], f.stream())))
  try {
    if (uploads.some((r) => r.status === 'rejected'))
      throw new HttpError(503, 'A photo did not upload. Please try again.')
    const [result] = await db.batch([
      insert,
      ...files.map((f, i) =>
        db
          .prepare(
            "INSERT INTO media(id,rig_id,purpose,parent,content_type) SELECT ?,?,'request',?,? WHERE EXISTS (SELECT id FROM requests WHERE id=?)"
          )
          .bind(photos[i], rig, requestId, f.type, requestId)
      ),
    ])
    if (!result.meta.changes)
      throw new HttpError(429, 'Several requests are already in. Please try again in an hour.')
  } catch (error) {
    const winner = await existing()
    if (keys.length && winner?.id !== requestId) await env.MEDIA.delete(keys)
    if (winner) return json(winner)
    throw error
  }
  const sent = await deliver(env, requestId, demo)
  return json({ id: requestId, state: sent ? 'sent' : 'pending' }, sent ? 201 : 202)
}
