const storageKey = 'mmrv-guest'
let token
export function forget() {
  token = null
  sessionStorage.removeItem(storageKey)
}
export async function openGarage() {
  const params = new URLSearchParams(location.hash.slice(1))
  if (params.has('key')) {
    forget()
    token = params.get('key')
    history.replaceState(null, '', '/')
    if (!/^[\w-]{43}$/.test(token)) throw Error('This garage link looks incomplete.')
    sessionStorage.setItem(storageKey, token)
  } else {
    token = sessionStorage.getItem(storageKey)
    if (!token) {
      if (!document.documentElement.hasAttribute('data-demo')) return null
      const res = await fetch('/api/demo', { redirect: 'error' })
      if (!res.ok) return null
      token = (await res.json()).token
    }
  }
  return loadGarage()
}
async function request(path, options = {}) {
  const response = await fetch(path, {
    method: options.body ? 'POST' : 'GET',
    redirect: 'error',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token, ...options.headers },
    body: options.body,
    signal: AbortSignal.timeout(options.body ? 60000 : 20000),
  })
  if (response.status === 403) {
    forget()
    throw Object.assign(Error('This link is no longer active. Ask the shop for a new one.'), { revoked: true })
  }
  if (!response.ok) throw Error((await response.json()).error || 'Please try again.')
  return response
}
export const loadGarage = async () => (await request('/api/garage')).json()
export async function getFile(id) {
  const { url } = await (await request('/api/link/' + id)).json()
  return URL.createObjectURL(await (await request(url)).blob())
}
export async function sendRequest(key, services, equipment, note, files) {
  const form = new FormData()
  form.set('kind', 'service')
  for (const id of services) form.append('serviceId', id)
  form.set('note', note)
  for (const id of equipment) form.append('equipmentId', id)
  for (const file of files) form.append('photo', file)
  return (await request('/api/requests', { body: form, headers: { 'Idempotency-Key': key } })).json()
}
