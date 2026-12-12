import { digest } from './access.js'
import { catalog, maintenance } from './catalog.js'

const tools = ['customers_list', 'schedules_list', 'invoices_list', 'estimates_list']
const stages = new Map([
  ['pending', 'Booked'],
  ['scheduled', 'Booked'],
  ['booked', 'Booked'],
  ['parts ordered', 'Parts Ordered'],
  ['ready to schedule', 'Ready to Schedule'],
  ['en route', 'In Progress'],
  ['on the way', 'In Progress'],
  ['in progress', 'In Progress'],
  ['on site', 'In Progress'],
])
const titles = new Map(catalog.map((item) => [item.name, item.label]))
for (const group of maintenance) {
  for (const item of group.options) {
    if (item.id.startsWith('ac-')) titles.set(item.name, group.label)
  }
}
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago' })
const identifier = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
function ensure(ok) {
  if (!ok) throw new Error('Incomplete or ambiguous QuoteIQ response.')
}
function date(...dates) {
  const value = dates.find((d) => d && Number.isFinite(new Date(d).getTime()))
  ensure(value)
  return new Date(value)
}
function label(row) {
  // Exact catalog matches only. A custom line item may contain a case note.
  const services = row.raw.schedule_services_list || row.raw.service_list || []
  return (
    [...new Set(services.map((item) => titles.get(item.service_name)).filter(Boolean))].slice(0, 2).join(' + ') ||
    'RV service'
  )
}

function rigProfile(customer, addressId) {
  const addresses = customer.raw.customer_addresses_list.filter((a) => a.place_id === addressId)
  ensure(addresses.length === 1)
  const person = [customer.raw.first_name, customer.raw.last_name].filter(Boolean).join(' ').trim()
  ensure(person && person.length <= 120)
  const profile = { customer: person }
  // The shop can enrich an address with typed rig data. Never mine notes, labels,
  // custom service descriptions or an address string for guest-visible fields.
  const rig = addresses[0].rig || addresses[0].rv || {}
  if (Number.isInteger(rig.year) && rig.year >= 1900 && rig.year <= 2100) profile.year = rig.year
  for (const k of ['make', 'model', 'vin', 'type', 'roof', 'battery', 'solar']) {
    const value = rig[k]
    const max = ['roof', 'battery', 'solar'].includes(k) ? 300 : 120
    if (typeof value === 'string' && value.trim() && value.length <= max) profile[k] = value.trim()
  }
  return profile
}

function scoped(rows, { customerId, addressId }, addressKey) {
  const ids = new Set()
  return rows.filter((r) => {
    ensure(identifier(r.id) && !ids.has(r.id) && r.raw?.customer_id === customerId)
    ids.add(r.id)
    ensure((!r.raw.doc_id || r.raw.doc_id === r.id) && (!r.links?.customerId || r.links.customerId === customerId))
    const { address_id, customer_address_id } = r.raw
    return (
      r.raw[addressKey] === addressId &&
      (address_id == null || address_id === addressId) &&
      (customer_address_id == null || customer_address_id === addressId)
    )
  })
}
function status(row) {
  return String(row.statusLabel || row.status || '')
    .trim()
    .toLowerCase()
    .replaceAll('_', ' ')
}
function bill(row, kind) {
  const invoice = kind === 'Invoice'
  const total = row.amounts?.total ?? row.raw.total
  const paid = invoice ? (row.amounts?.paid_amount ?? row.raw.paid_amount ?? 0) : 0
  ensure(Number.isFinite(total) && total >= 0 && Number.isFinite(paid) && paid >= 0)
  const amountCents = Math.round(total * 100) - Math.round(paid * 100)
  if (amountCents <= 0) return
  const number = String(invoice ? row.raw.invoice_number : row.raw.estimate_no)
  const prefix = invoice ? 'INV' : 'EST'
  const id = /^\d{1,14}$/.test(number) ? prefix + '-' + number : prefix + '-' + row.id.slice(-8)
  const url = 'https://quoteiq-2.web.app/' + (invoice ? 'invoices' : 'estimates') + '/' + row.id
  return {
    id,
    kind,
    title: label(row),
    date: day.format(date(row.dates?.created_at, row.raw.created_at)),
    amountCents,
    url,
  }
}

// Keep raw documents and stable source identifiers out of the shared payload.
export async function projectQuoteIQ(mapping, rows) {
  const { customerId, addressId } = mapping
  ensure(identifier(customerId) && identifier(addressId))
  const [customer] = rows.customers_list
  ensure(rows.customers_list.length === 1 && customer?.id === customerId && customer.raw?.doc_id === customerId)
  const profile = rigProfile(customer, addressId)
  const schedules = scoped(rows.schedules_list, mapping, 'customer_address_id')
  const invoices = scoped(rows.invoices_list, mapping, 'address_id')
  const estimates = scoped(rows.estimates_list, mapping, 'address_id')
  const jobs = [],
    billing = [],
    history = []
  const completed = new Set()
  let recentVisit
  const now = Date.now()
  const ref = async (type, record) => 'qi-' + (await digest([type, customerId, addressId, record.id].join('/')))
  for (const schedule of schedules) {
    const state = status(schedule)
    const stage = stages.get(state)
    const done = ['done', 'complete', 'completed'].includes(state)
    if (!stage && !done) continue
    const { raw, dates } = schedule
    const invoice = invoices.find((i) => i.id === raw.schedule_invoice_id)
    const title = label(invoice || schedule)
    const when = date(dates?.schedule_starts_at, raw.schedule_starts_at, dates?.scheduled_at, raw.scheduled_at)
    const id = await ref('schedule', schedule)
    if (done) {
      if (invoice) completed.add(invoice.id)
      // Leave the final step visible for two days. A payment alone is not a visit.
      if (when <= now && now - when < 48 * 3600000 && (!recentVisit || when > recentVisit.when)) {
        recentVisit = { when, id, title }
      }
      history.push({ id, title, date: day.format(when), summary: 'Service completed.' })
    } else {
      const updated = date(dates?.updated_at, raw.updated_at, dates?.scheduled_at, raw.scheduled_at, when)
      jobs.push({
        id,
        title,
        stage,
        updated: updated.toISOString(),
        dates: [day.format(when)],
        detail: 'Scheduled for ' + day.format(when) + '.',
      })
    }
  }
  if (!jobs.length && recentVisit) {
    const { id, title, when } = recentVisit
    jobs.push({
      id,
      title,
      stage: 'Complete',
      updated: when.toISOString(),
      dates: [],
      detail: 'Service completed on ' + day.format(when) + '.',
    })
  }
  for (const row of invoices) {
    const state = status(row)
    if (['paid', 'completed', 'complete'].includes(state) && !completed.has(row.id)) {
      const when = date(row.dates?.paid_at, row.raw.paid_at, row.dates?.created_at, row.raw.created_at)
      history.push({
        id: await ref('invoice', row),
        date: day.format(when),
        title: label(row),
        summary: state === 'paid' ? 'Invoice paid.' : 'Invoice completed.',
      })
    }
    if (['pending', 'open', 'unpaid', 'overdue', 'partial', 'partially paid', 'sent', 'viewed'].includes(state)) {
      const open = bill(row, 'Invoice')
      if (open) billing.push(open)
    }
  }
  for (const row of estimates) {
    if (
      !['open', 'pending', 'sent', 'viewed'].includes(status(row)) ||
      row.raw.payment_status ||
      row.raw.invoice_status ||
      row.raw.invoice_id ||
      row.raw.accepted_at ||
      row.raw.declined_at ||
      invoices.some((i) => i.raw.estimate_id === row.id)
    )
      continue
    const open = bill(row, 'Estimate')
    if (open) billing.push(open)
  }
  history.sort((a, b) => b.date.localeCompare(a.date))
  ensure(jobs.length <= 12 && billing.length <= 12)
  return { profile, jobs, billing, history }
}

async function readRpc(response, id) {
  const stream = response.headers.get('content-type')?.includes('text/event-stream')
  const decoder = new TextDecoder()
  let buffer = '',
    length = 0
  for await (const chunk of response.body) {
    length += chunk.byteLength
    ensure(length <= 2 * 1024 * 1024)
    buffer += decoder.decode(chunk, { stream: true })
    if (stream) {
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = events.pop()
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5))
          .join('\n')
        if (!data) continue
        const rpc = JSON.parse(data)
        if (rpc.id === id) return rpc
      }
    }
  }
  ensure(!stream)
  return JSON.parse(buffer + decoder.decode())
}

export async function readQuoteIQ(env, mapping, fetcher = fetch) {
  try {
    ensure(identifier(mapping.customerId) && identifier(mapping.addressId))
    const endpoint = new URL(env.QUOTEIQ_MCP_URL)
    ensure(
      endpoint.protocol === 'https:' &&
        !endpoint.username &&
        !endpoint.password &&
        !endpoint.hash &&
        !endpoint.search &&
        env.QUOTEIQ_TOKEN?.trim()
    )
    const headers = new Headers({
      Authorization: 'Bearer ' + env.QUOTEIQ_TOKEN,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    })
    let callId = 0
    async function rpc(method, params, notification = false) {
      const id = notification ? undefined : ++callId
      const response = await fetcher(endpoint.href, {
        method: 'POST',
        redirect: 'manual',
        headers,
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      })
      ensure(response.ok)
      if (notification) {
        await response.body?.cancel()
        return
      }
      const message = await readRpc(response, id)
      ensure(
        message.jsonrpc === '2.0' &&
          message.id === id &&
          message.result &&
          !message.error &&
          !message.result.isError
      )
      const session = response.headers.get('mcp-session-id')
      if (session) headers.set('mcp-session-id', session)
      return message.result
    }
    const init = await rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'mmrv-garage', version: '2.0.0' },
    })
    ensure(['2025-03-26', '2025-06-18', '2025-11-25'].includes(init.protocolVersion))
    headers.set('mcp-protocol-version', init.protocolVersion)
    await rpc('notifications/initialized', {}, true)
    const rows = {}
    for (const name of tools) {
      const args =
        name === 'customers_list'
          ? { recordId: mapping.customerId, limit: 1 }
          : { fieldEquals: { customer_id: mapping.customerId }, datePreset: 'all', limit: 10 }
      const records = []
      const cursors = new Set()
      let cursor
      do {
        ensure(callId < 14)
        const response = await rpc('tools/call', { name, arguments: { ...args, includeRaw: true, cursor } })
        const result =
          response.structuredContent || JSON.parse(response.content.find((block) => block.type === 'text').text)
        ensure(result.actionKey === name && result.status === 'executed')
        const { data } = result.execution
        ensure(Array.isArray(data.records))
        records.push(...data.records)
        const more = data.pagination?.hasMore
        cursor = more ? data.pagination.nextCursor : null
        ensure(
          more
            ? typeof cursor === 'string' && !!cursor && !cursors.has(cursor)
            : !data.truncated && !data.pagination?.truncated && !data.pagination?.scanLimitReached
        )
        cursors.add(cursor)
      } while (cursor)
      rows[name] = records
    }
    return await projectQuoteIQ(mapping, rows)
  } catch {
    // RPC errors and parser diagnostics can echo identifying or sensitive fields.
    throw new Error('QuoteIQ read did not complete.')
  }
}
