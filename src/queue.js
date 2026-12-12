import { catalog, serviceOptions } from './catalog.js'
const scopeNames = new Set(serviceOptions.filter((o) => o.scope).map((o) => o.label))
const serviceNames = new Set(catalog.map((s) => s.name))
const queueUrl = 'https://mmrv-records.mmrv-ops-relay.workers.dev/v1/queue'
const requestKey = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

// Comm rows become Markdown in Records. Only use short shop-supplied labels.
function label(value) {
  return value
    .replace(/[^\p{L}\p{N}\p{M} &'’+().-]+/gu, ' ')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 120)
}

export function makeQueuePayload({
  requestId,
  customer,
  rigTitle,
  equipmentNames,
  services,
  scopes = [],
  note,
  photoCount,
  ownerOrigin,
}) {
  if (
    !requestKey.test(requestId) ||
    !Array.isArray(services) ||
    !services.length ||
    !services.every((name) => serviceNames.has(name)) ||
    !Array.isArray(scopes) ||
    !scopes.every((name) => scopeNames.has(name)) ||
    !Number.isInteger(photoCount) ||
    photoCount < 0 ||
    photoCount > 3
  ) {
    throw new Error('Invalid service request')
  }
  const owner = new URL(ownerOrigin)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(owner.hostname)
  if (owner.username || owner.password || (owner.protocol !== 'https:' && !(local && owner.protocol === 'http:'))) {
    throw new Error('Invalid owner origin')
  }
  const ref = new URL('/owner', owner.origin)
  ref.searchParams.set('request', requestId)
  const first = label(customer.trim().split(/\s+/)[0])
  const title = 'RV service'
  const equipment = [...new Set(equipmentNames.map(label).filter(Boolean))]
  const attachments = [
    note?.trim() && 'guest note',
    photoCount && `${photoCount} photo${photoCount === 1 ? '' : 's'}`,
  ].filter(Boolean)

  // The add-row handler assigns by Owner. Lane is envelope metadata only.
  const fields = {
    Name: [title, first, label(rigTitle), requestId.slice(0, 8)].filter(Boolean).join(' · '),
    Status: 'Open',
    Owner: 'June',
    Next: 'Review the garage request and follow up with the guest.',
    Ref: ref.href,
  }
  const body = [
    'QuoteIQ services: ' + services.join(', '),
    scopes.length && 'Requested scope: ' + scopes.join(', '),
    equipment.length && `Equipment: ${equipment.join(', ')}`,
    attachments.length && `In the private garage: ${attachments.join(' and ')}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return JSON.stringify({
    lane: 'june',
    lines: [{ from: 'garage', lane: 'june', page: 'Comm board', action: 'add-row', fields, body }],
  })
}

async function readReceipt(response) {
  // Even a refusal can have HTTP 200. Bound the response and discard upstream
  // error bodies rather than recording a login page or customer data.
  let size = 0
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > 16384) throw new Error('Oversized receipt')
    text += decoder.decode(chunk, { stream: true })
  }
  const { results } = JSON.parse(text + decoder.decode())
  if (
    Array.isArray(results) &&
    results.length === 1 &&
    results[0]?.line === 1 &&
    results[0].status === 'applied' &&
    typeof results[0].id === 'string' &&
    /^C-\d{4}$/.test(results[0].id)
  ) {
    return results[0].id
  }
  throw new Error('Invalid receipt')
}

export async function sendQueue(env, requestId, payload, fetcher = fetch) {
  if (!requestKey.test(requestId) || typeof payload !== 'string') throw new Error('Invalid queue request')
  if (
    !/^[a-zA-Z0-9_-]{43}$/.test(env.QUEUE_TOKEN) ||
    !env.QUEUE_CLIENT_ID?.trim() ||
    !env.QUEUE_CLIENT_SECRET?.trim()
  ) {
    throw new Error('Queue credentials missing or invalid')
  }
  try {
    const response = await fetcher(queueUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: {
        'CF-Access-Client-Id': env.QUEUE_CLIENT_ID,
        'CF-Access-Client-Secret': env.QUEUE_CLIENT_SECRET,
        Authorization: `Bearer ${env.QUEUE_TOKEN}`,
        'User-Agent': 'MMRV-Garage/2.0',
        'Content-Type': 'application/json',
        'Idempotency-Key': requestId,
      },
      body: payload,
    })
    if (response.status === 200) return await readReceipt(response)
    await response.body?.cancel()
  } catch {
    // Fetch errors and refusal details can include sensitive strings.
  }
  throw new Error('Records did not confirm a queue row')
}
