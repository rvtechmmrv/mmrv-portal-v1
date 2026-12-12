import { z } from 'zod'
import { deny, digest, equal, HttpError, invalid, json, missing, sign } from './access.js'
import { documentKind, id, profile } from './garage.js'

export const objectKey = (rig, id) => 'garage/' + rig + '/' + id
export const requestKey = (request) => z.uuidv4().parse(request.headers.get('Idempotency-Key'))

// Atomically count before writing any objects. An interrupted upload consumes
// headroom rather than letting untracked R2 objects escape the cap.
export async function reserveMedia(db, files) {
  if (!files.length) return
  const bytes = files.reduce((sum, file) => sum + file.size, 0)
  const result = await db
    .prepare(
      "UPDATE media_budget SET bytes_used=bytes_used+?1, month=strftime('%Y-%m','now'), " +
        "writes=(CASE WHEN month=strftime('%Y-%m','now') THEN writes ELSE 0 END)+?2 " +
        'WHERE id=1 AND bytes_used+?1<=byte_limit AND ' +
        "(CASE WHEN month=strftime('%Y-%m','now') THEN writes ELSE 0 END)+?2<=write_limit"
    )
    .bind(bytes, files.length)
    .run()
  if (!result.meta.changes)
    throw new HttpError(507, 'The shop’s upload limit has been reached. Please try without a file.')
}

export async function parseBody(request, max = 128 * 1024) {
  const length = Number(request.headers.get('content-length'))
  if (!length || length > max) throw new HttpError(413, 'This upload is too large or missing its size.')
  const type = request.headers.get('content-type') || ''
  try {
    if (max > 128 * 1024 && type.startsWith('multipart/form-data;')) return await request.formData()
    if (max === 128 * 1024 && type.split(';')[0] === 'application/json') return await request.json()
  } catch {
    invalid()
  }
  invalid('Use the form to send your request.')
}

export async function checkFile(file, pdf = false) {
  if (!(file instanceof File) || file.size < 12 || file.size > (pdf ? 8 : 5) * 1024 * 1024)
    invalid(pdf ? 'Use a PDF up to 8 MB.' : 'Choose a photo up to 5 MB.')
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const header = String.fromCharCode(...bytes)
  const match = pdf
    ? file.type === 'application/pdf' && header.startsWith('%PDF-')
    : (file.type === 'image/jpeg' && header.startsWith('\xff\xd8\xff')) ||
      (file.type === 'image/png' && header.startsWith('\x89PNG\r\n\x1a\n')) ||
      (file.type === 'image/webp' && header.startsWith('RIFF') && header.slice(8) === 'WEBP')
  if (!match) invalid(pdf ? 'Choose a PDF report.' : 'Choose a JPEG, PNG or WebP photo.')
}
export function mediaRow(db, rig, media, purpose, parent, file, meta = {}) {
  return db
    .prepare('INSERT INTO media(id,rig_id,purpose,parent,content_type,title,kind,date) VALUES(?,?,?,?,?,?,?,?)')
    .bind(media, rig, purpose, parent, file.type, meta.title || null, meta.kind || null, meta.date || null)
}

export async function addRecord(env, req, plate) {
  const form = await parseBody(req, 9 * 1024 * 1024)
  const rig = id.parse(form.get('id'))
  const row = await env.DB.prepare('SELECT profile FROM rigs WHERE id=?').bind(rig).first()
  if (!row) missing()
  const db = env.DB,
    operations = []
  let file, mediaId
  if (plate) {
    const item = id.parse(form.get('equipmentId'))
    if (!profile.parse(JSON.parse(row.profile)).equipment.some((e) => e.id === item)) missing()
    mediaId = await digest(rig + '/' + item + '/' + requestKey(req))
    if (await db.prepare('SELECT id FROM media WHERE id=?').bind(mediaId).first()) return rig
    file = form.get('photo')
    await checkFile(file)
    operations.push(
      db.prepare("UPDATE media SET active=0 WHERE rig_id=? AND purpose='plate' AND parent=?").bind(rig, item),
      mediaRow(db, rig, mediaId, 'plate', item, file)
    )
  } else {
    const key = form.get('historyId')
    if (!key) missing()
    const entry = await db
      .prepare('SELECT title,date FROM garage_history WHERE rig_id=? AND id=?')
      .bind(rig, id.parse(key))
      .first()
    if (!entry) missing()
    file = form.get('document')
    await checkFile(file, true)
    mediaId = crypto.randomUUID()
    const kind = documentKind.parse(form.get('kind'))
    operations.push(mediaRow(db, rig, mediaId, 'document', key, file, { ...entry, kind }))
  }
  if (file) {
    await reserveMedia(db, [file])
    await env.MEDIA.put(objectKey(rig, mediaId), file.stream(), { onlyIf: { etagDoesNotMatch: '*' } })
  }
  await db.batch(operations)
  return rig
}

export async function readMedia(env, mediaId, guest, url, issue = false) {
  if (guest) {
    const now = Math.floor(Date.now() / 1000)
    const exp = issue ? now + 120 : Number(url.searchParams.get('exp'))
    if (!Number.isSafeInteger(exp) || exp <= now || exp > now + 120) deny()
    const signature = await sign(
      env.GARAGE_KEY,
      'media/' + guest.id + '/' + guest.guest_hash + '/' + mediaId + '/' + exp
    )
    const received = url.searchParams.get('sig')
    if (!issue && (!/^[\w-]{43}$/.test(received) || !equal(signature, received))) deny()
    const match = await env.DB.prepare('SELECT id FROM garage_media WHERE rig_id=? AND id=?')
      .bind(guest.id, mediaId)
      .first()
    if (!match) missing()
    if (issue) return json({ url: '/api/media/' + mediaId + '?exp=' + exp + '&sig=' + signature })
  }
  const row = await env.DB.prepare('SELECT rig_id,content_type FROM media WHERE id=? AND active=1')
    .bind(mediaId)
    .first()
  if (!row || (guest && row.rig_id !== guest.id)) missing()
  const file = await env.MEDIA.get(objectKey(row.rig_id, mediaId))
  if (!file) missing()
  return new Response(file.body, {
    headers: {
      'Content-Type': row.content_type,
      'Content-Length': String(file.size),
      'Content-Disposition':
        row.content_type === 'application/pdf' ? 'attachment; filename="MMRV-report.pdf"' : 'inline',
    },
  })
}
