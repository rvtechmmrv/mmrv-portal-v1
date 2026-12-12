// Only the public app shell goes into Cache Storage. Customer data and queued
// pictures live here, sealed with a non-exportable key held only while unlocked.
import { openDB } from 'idb'

let connection
function database() {
  return (connection ??= openDB('mmrv-truck', 1, {
    upgrade(db) {
      db.createObjectStore('vault')
      // If Mitch captures the same appliance twice, the newest shot must win.
      db.createObjectStore('outbox', { autoIncrement: true })
    },
  }))
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const random = (n) => crypto.getRandomValues(new Uint8Array(n))
const encode = (value) => encoder.encode(JSON.stringify(value))
const decode = (bytes) => JSON.parse(decoder.decode(bytes))

async function derive(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function seal({ key, id }, purpose, bytes) {
  const iv = random(12)
  const additionalData = encoder.encode(id + '/' + purpose)
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes) }
}

function unseal({ key, id }, purpose, { iv, data }) {
  const additionalData = encoder.encode(id + '/' + purpose)
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, data)
}

export async function status() {
  const db = await database()
  const [config, pending] = await Promise.all([db.get('vault', 'config'), db.count('outbox')])
  return { configured: !!config, denied: !!config?.denied, pending }
}

// An explicit Access denial requires a fresh online sign-in before offline use.
export async function deny() {
  const db = await database()
  const tx = db.transaction('vault', 'readwrite')
  const config = await tx.store.get('config')
  if (config) await tx.store.put({ ...config, denied: true }, 'config')
  await tx.done
}

const snapshot = (session, cards, savedAt) =>
  seal(session, 'cards', encode({ owner: session.owner, cards, savedAt }))

export async function create(passphrase, owner, cards) {
  const config = { salt: random(16), id: crypto.randomUUID() }
  const session = { id: config.id, key: await derive(passphrase, config.salt), owner, plates: {} }
  const savedAt = Date.now()
  const encrypted = await snapshot(session, cards, savedAt)
  const db = await database()
  const tx = db.transaction('vault', 'readwrite')
  // add() prevents replacing a vault created concurrently by another tab.
  await Promise.all([tx.store.add(config, 'config'), tx.store.add(encrypted, 'cards'), tx.done])
  return { session, savedAt }
}

export async function unlock(passphrase, onlineOwner) {
  const db = await database()
  const [config, encrypted] = await Promise.all([db.get('vault', 'config'), db.get('vault', 'cards')])
  if (!config || (config.denied && !onlineOwner)) throw Error('Sign in online to unlock this device.')
  const session = { id: config.id, key: await derive(passphrase, config.salt) }
  let stored
  try {
    stored = decode(await unseal(session, 'cards', encrypted))
  } catch {
    throw Error('Could not unlock the vault. Check your passphrase.')
  }
  if (onlineOwner && stored.owner !== onlineOwner) throw Error('Sign in as the owner who saved this vault.')
  session.owner = stored.owner
  const index = await db.get('vault', 'plates')
  session.plates = index ? decode(await unseal(session, 'plates', index)) : {}
  session.revision = index?.revision
  // A new matching Access login allows pending photos to be acknowledged
  // before replacing the snapshot on the first successful sync.
  if (onlineOwner && config.denied) await write(session, () => {}, true)
  return { session, cards: stored.cards, savedAt: stored.savedAt }
}

async function write(session, operation, revalidated = false) {
  const db = await database()
  const tx = db.transaction(['vault', 'outbox'], 'readwrite')
  const vault = tx.objectStore('vault')
  const config = await vault.get('config')
  // A wiped or replaced store must stay empty of writes from stale tabs.
  if (config?.id !== session.id || (config.denied && !revalidated)) throw Error('Sign in again to use the vault.')
  if (config.denied) await vault.put({ ...config, denied: false }, 'config')
  await operation(vault, tx.objectStore('outbox'))
  await tx.done
}

export async function save(session, cards) {
  const savedAt = Date.now()
  const encrypted = await snapshot(session, cards, savedAt)
  await write(session, (vault) => vault.put(encrypted, 'cards'), true)
  // A new photo ID invalidates the old plate, even on the same appliance.
  const active = new Set(cards.flatMap((rig) => rig.equipment.map((item) => plateKey(rig.id, item))))
  const next = { ...session.plates }
  const removed = []
  for (const key of Object.keys(next)) {
    if (active.has(key)) continue
    removed.push(next[key])
    delete next[key]
  }
  if (removed.length)
    await updatePlates(session, next, (vault) => Promise.all(removed.map((id) => vault.delete(id))))
  return savedAt
}

// Both the lookup table and the pictures are sealed. IndexedDB sees only
// random record IDs. Bind each picture to its rig, appliance and media ID.
const plateKey = (rigId, item) => ['plate', rigId, item.id, item.photoId].join('/')
export const hasPlate = (session, rigId, item) => !!session?.plates[plateKey(rigId, item)]

async function updatePlates(session, plates, change) {
  const revision = crypto.randomUUID()
  const index = await seal(session, 'plates', encode(plates))
  await write(session, async (vault) => {
    if ((await vault.get('plates'))?.revision !== session.revision)
      throw Error('Offline photos changed in another tab. Unlock the vault again.')
    await Promise.all([change(vault), vault.put({ ...index, revision }, 'plates')])
  })
  session.plates = plates
  session.revision = revision
}

export async function savePlate(session, rigId, item, file) {
  const key = plateKey(rigId, item)
  const id = crypto.randomUUID()
  const payload = await new Blob([file.type, '\n', file]).arrayBuffer()
  const encrypted = await seal(session, key, payload)
  await updatePlates(session, { ...session.plates, [key]: id }, (vault) => vault.add(encrypted, id))
}

export async function readPlate(session, rigId, item) {
  const key = plateKey(rigId, item)
  const row = await (await database()).get('vault', session.plates[key])
  const bytes = new Uint8Array(await unseal(session, key, row))
  const end = bytes.indexOf(10)
  return new Blob([bytes.subarray(end + 1)], { type: decoder.decode(bytes.subarray(0, end)) })
}

export async function stage(session, rigId, equipmentId, file) {
  const id = crypto.randomUUID()
  const metadata = encode({ rigId, equipmentId, type: file.type })
  const payload = await new Blob([metadata, '\n', file]).arrayBuffer()
  const encrypted = await seal(session, 'photo/' + id, payload)
  await write(session, (_, outbox) => outbox.add({ ...encrypted, id }))
}

// Keep a stable id across retries. Delete only after the Worker confirms it.
// Work one photo at a time to keep memory use bounded on a phone.
export async function flush(session, upload) {
  const db = await database()
  for (const key of await db.getAllKeys('outbox')) {
    const encrypted = await db.get('outbox', key)
    if (!encrypted) continue
    const { id } = encrypted
    const bytes = new Uint8Array(await unseal(session, 'photo/' + id, encrypted))
    const end = bytes.indexOf(10)
    const { rigId, equipmentId, type } = decode(bytes.subarray(0, end))
    const file = new File([bytes.subarray(end + 1)], 'plate', { type })
    await upload(rigId, equipmentId, file, id)
    await write(session, (_, outbox) => outbox.delete(key))
  }
}

export async function wipe() {
  const db = await database()
  const tx = db.transaction(['vault', 'outbox'], 'readwrite')
  await Promise.all([tx.objectStore('vault').clear(), tx.objectStore('outbox').clear(), tx.done])
}
