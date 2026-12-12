import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Camera,
  ChevronRight,
  CloudOff,
  Copy,
  FileText,
  HardDrive,
  Link2,
  LockKeyhole,
  Pencil,
  Phone,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  Wifi,
  X,
} from 'lucide-react'
import QRCode from 'qrcode'
import * as truck from './truck'
import './owner.css'

class Offline extends Error {}
class Denied extends Error {}

async function api(path = '', body, headers = {}) {
  const form = body instanceof FormData
  let response
  try {
    response = await fetch('/api/owner' + path, {
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(body ? 30000 : 8000),
      method: body ? 'POST' : 'GET',
      headers: body && !form ? { 'Content-Type': 'application/json' } : headers,
      body: form ? body : JSON.stringify(body),
    })
  } catch {
    throw new Offline()
  }
  // Access can redirect to an identity provider. Never follow a redirect with
  // uploaded data or mistake a login page for a loss of signal.
  if (response.type === 'opaqueredirect' || [401, 403].includes(response.status)) throw new Denied()
  if (path.startsWith('/media/') && response.ok) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(response.headers.get('content-type')))
      throw Error('Could not download this plate.')
    return response.blob()
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('Sign in again to load the garage.')
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Could not reach the shop. Try again.')
  return data
}

function upload(id, equipmentId, photo, key) {
  const form = new FormData()
  form.set('id', id)
  form.set('equipmentId', equipmentId)
  form.set('photo', photo, 'plate.' + photo.type.split('/')[1])
  return api('/plate', form, { 'Idempotency-Key': key })
}

const rigName = (rig) => [rig.year, rig.make, rig.model].join(' ')
const fmtDate = (date) =>
  date
    ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Unknown'
const shopDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago' })
const media = (id) => '/api/owner/media/' + encodeURIComponent(id)
const requested = () => new URLSearchParams(location.search).get('request')
const categories = {
  ac: 'AC',
  furnace: 'Furnace',
  water: 'Water heater',
  fridge: 'Refrigerator',
  power: 'Converter or inverter',
  awning: 'Awning',
  leveling: 'Leveling',
  solar: 'Solar',
  other: 'Other',
}
const emptyRig = { membership: { enabled: false, var: false }, equipment: [] }

function Button({ icon: Icon, children, primary, ...props }) {
  return (
    <button type="button" className={primary ? 't-btn t-primary' : 't-btn'} {...props}>
      {Icon && <Icon size={17} aria-hidden />}
      {children}
    </button>
  )
}

function Modal({ title, close, children, error, busy }) {
  const dialog = useRef()
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="t-modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="t-between t-bar">
        <h2>{title}</h2>
        <Button icon={X} aria-label="Close" disabled={busy} onClick={close} />
      </div>
      {error && (
        <p role="alert" className="t-warn">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="t-fields">
        {children}
      </fieldset>
    </dialog>
  )
}

function Editor({ rig = emptyRig, submit }) {
  const [items, setItems] = useState(rig.equipment)
  const fields = (object, labels, prefix = '') =>
    Object.entries(labels).map(([key, label]) => {
      const type = key === 'year' ? 'number' : ['installed', 'warranty'].includes(key) ? 'date' : 'text'
      return (
        <label key={key}>
          {label}
          <input
            type={type}
            name={prefix + key}
            defaultValue={object[key]}
            readOnly={Boolean(rig.id && !prefix && (key === 'customer' || (key === 'vin' && rig.vin)))}
            maxLength={['roof', 'battery', 'solar'].includes(key) ? 300 : 120}
            required={['customer', 'make', 'model', 'year', 'name'].includes(key)}
          />
        </label>
      )
    })
  function save(e) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const values = (names, prefix = '') =>
      Object.fromEntries(names.split(' ').map((name) => [name, f.get(prefix + name).trim()]))
    submit({
      id: rig.id,
      ...values('customer make model vin type roof battery solar'),
      year: Number(f.get('year')),
      membership: { enabled: f.has('enabled'), var: f.has('var') },
      equipment: items.map(({ id }) => ({
        id,
        ...values('category name model brand serial installed warranty', id + '-'),
      })),
    })
  }
  return (
    <form onSubmit={save} className="t-stack">
      {rig.id && <p>For a different guest or RV, start a new garage to keep their records separate.</p>}
      {rig.quoteiq && <p>QuoteIQ updates the rig details it has on file.</p>}
      <div className="t-grid">
        {fields(rig, {
          customer: 'Guest name',
          year: 'Year',
          make: 'Make',
          model: 'Model',
          type: 'Rig type',
          vin: 'VIN',
          roof: 'Roof type',
          battery: 'Battery',
          solar: 'Solar',
        })}
      </div>
      <div className="t-block t-stack">
        <h3>Membership</h3>
        <label className="t-check">
          <input type="checkbox" name="enabled" defaultChecked={rig.membership?.enabled} />
          MMRV Member Plan · $119/yr
        </label>
        <p>Labor is $135/hr. Every fourth paid visit includes the $75 service call, trip only.</p>
        <label className="t-check">
          <input type="checkbox" name="var" defaultChecked={rig.membership?.var} />
          VAR · Veterans, Active Duty &amp; First Responders · $39/yr
        </label>
        <p>Labor is $127.50/hr with $39 off the first ticket. VAR has no free service-call bank.</p>
      </div>
      <h3>Equipment</h3>
      {items.map((item) => (
        <details className="t-block" key={item.id} open={!item.name}>
          <summary>{item.name || 'New appliance'}</summary>
          <div className="t-grid">
            <label>
              Category
              <select name={item.id + '-category'} defaultValue={item.category || 'other'}>
                {Object.entries(categories).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {fields(
              item,
              {
                name: 'Appliance name',
                brand: 'Brand',
                model: 'Model number',
                serial: 'Serial number',
                installed: 'Installed',
                warranty: 'Warranty expires',
              },
              item.id + '-'
            )}
            {!item.name && (
              <Button icon={Trash2} onClick={() => setItems(items.filter((a) => a !== item))}>
                Remove
              </Button>
            )}
          </div>
        </details>
      ))}
      <Button
        icon={Plus}
        disabled={items.length >= 40}
        onClick={() => setItems([...items, { id: crypto.randomUUID() }])}
      >
        Add appliance
      </Button>
      <div className="t-submit">
        <Button primary type="submit">
          Save rig
        </Button>
      </div>
    </form>
  )
}

function QuoteIQ({ rig, submit }) {
  const source = rig.quoteiq
  const syncedAt = source?.syncedAt || rig.asOf
  const idField = (name, label) => (
    <label>
      {label}
      <input
        name={name}
        defaultValue={source?.[name]}
        maxLength={128}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck="false"
        required
        readOnly={!!source}
      />
    </label>
  )
  function connect(e) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    submit({ id: rig.id, customerId: form.get('customerId').trim(), addressId: form.get('addressId').trim() })
  }
  return (
    <form className="t-stack" onSubmit={connect}>
      <div>
        <h3>{rig.customer}</h3>
        <p>{rigName(rig)}</p>
        <p>{rig.vin}</p>
      </div>
      <p>
        QuoteIQ supplies the guest name, rig details on file, active jobs, estimates, invoices and completed work.
      </p>
      {idField('customerId', 'Customer ID')}
      {idField('addressId', 'Service address ID')}
      {source ? (
        <p>
          {syncedAt
            ? 'Last synced ' + new Date(syncedAt).toLocaleString('en-US')
            : 'Linked. Waiting for the first sync.'}
        </p>
      ) : (
        <>
          <p>
            Use the place ID for this service address. If the guest keeps two rigs there, leave this garage
            unlinked.
          </p>
          <label className="t-check">
            <input type="checkbox" required />I verified the guest, VIN and address. Only this rig uses that pair.
          </label>
          <Button primary type="submit" icon={Link2}>
            Link to QuoteIQ
          </Button>
        </>
      )}
    </form>
  )
}

function AttachDocument({ rig, entry, submit }) {
  return (
    <form
      className="t-stack"
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        form.set('id', rig.id)
        form.set('historyId', entry.id)
        submit(form)
      }}
    >
      <div>
        <h3>{entry.title}</h3>
        <p>
          {fmtDate(entry.date)} · {rigName(rig)}
        </p>
      </div>
      <p>The guest can download this PDF. Check the rig and leave out shop notes and costs.</p>
      <label>
        Document type
        <select name="kind">
          <option>Service report</option>
          <option>Inspection report</option>
          <option>Solar diagram</option>
        </select>
      </label>
      <label>
        PDF, up to 8 MB
        <input type="file" name="document" accept="application/pdf" required />
      </label>
      <Button primary type="submit">
        Save PDF
      </Button>
    </form>
  )
}

function PlateForm({ item, submit }) {
  const [preview, setPreview] = useState()
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview]
  )
  function pick(e) {
    const file = e.target.files[0]
    setPreview(file && URL.createObjectURL(file))
  }
  return (
    <form onSubmit={submit} className="t-stack">
      <h3>{item.name}</h3>
      <label>
        JPG, PNG or WebP up to 5 MB
        <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" onChange={pick} required />
      </label>
      {preview && <img className="t-preview" src={preview} alt="Plate photo preview" />}
      <p>This photo will be visible to the guest. Keep the whole plate in view.</p>
      <Button primary type="submit" icon={Camera}>
        Save photo
      </Button>
    </form>
  )
}

function OfflinePlate({ session, rig, item }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let active = true,
      src
    truck
      .readPlate(session, rig.id, item)
      .then((blob) => {
        if (active) setUrl((src = URL.createObjectURL(blob)))
      })
      .catch(() => {
        if (active) setUrl(null)
      })
    return () => {
      active = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [session, rig, item])
  return url ? (
    <img src={url} alt={item.name + ' data plate'} />
  ) : (
    <p>{url === null ? 'Cannot open this copy. Connect to view the plate.' : 'Opening saved plate…'}</p>
  )
}

function Sticker({ rig, rotate, online }) {
  const [copy, setCopy] = useState('')
  const { size, data } = useMemo(
    () => QRCode.create(rig.magicLink, { errorCorrectionLevel: 'Q' }).modules,
    [rig.magicLink]
  )
  let cells = ''
  data.forEach((bit, i) => {
    if (bit) cells += 'M' + (i % size) + ' ' + Math.floor(i / size) + 'h1v1h-1Z'
  })
  return (
    <div className="t-stack">
      <div className="t-sticker">
        <svg
          role="img"
          aria-label="Private garage QR code"
          viewBox={[-4, -4, size + 8, size + 8].join(' ')}
          shapeRendering="crispEdges"
        >
          <path d={cells} />
        </svg>
        <div>
          <b>MMRV</b>
          <strong>My RV Garage</strong>
          <p>{rigName(rig).length > 44 ? rigName(rig).slice(0, 42) + '…' : rigName(rig)}</p>
          <small>Scan to open your private garage. Keep this sticker inside your RV.</small>
        </div>
      </div>
      <p>Anyone with this code or link can open this garage. Share it only with the guest.</p>
      <div className="t-actions">
        <Button primary icon={Printer} onClick={() => window.print()}>
          Print sticker
        </Button>
        {navigator.share && (
          <Button
            icon={Share2}
            onClick={async () => {
              try {
                await navigator.share({ title: 'MMRV Garage', url: rig.magicLink })
              } catch (e) {
                if (e.name !== 'AbortError') setCopy('Copy the link to share it instead.')
              }
            }}
          >
            Share
          </Button>
        )}
        <Button
          icon={Copy}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(rig.magicLink)
              setCopy('Link copied.')
            } catch {
              setCopy('Select the link to copy it.')
            }
          }}
        >
          Copy link
        </Button>
      </div>
      {copy && <p role="status">{copy}</p>}
      <input aria-label="Guest link" readOnly value={rig.magicLink} onFocus={(e) => e.target.select()} />
      {online && (
        <button
          type="button"
          className="t-link"
          onClick={() => {
            if (confirm('Replace this private link? Any existing stickers and shared links will stop working.')) {
              setCopy('')
              rotate()
            }
          }}
        >
          Replace link and QR code
        </button>
      )}
    </div>
  )
}

function Device({ device, session, onSubmit, wipe }) {
  const creating = !device.configured
  return (
    <div className="t-stack">
      {session ? (
        <p>Offline access is unlocked. Lock the vault before handing off your phone.</p>
      ) : (
        <form
          className="t-stack"
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit(new FormData(e.currentTarget))
          }}
        >
          {creating && (
            <p>
              Only use a private device. Your passphrase protects every guest link and rig card saved on this phone.
              It can’t be recovered.
            </p>
          )}
          <label>
            Vault passphrase
            <input
              required
              minLength={12}
              type="password"
              name="phrase"
              autoComplete={creating ? 'new-password' : 'current-password'}
            />
          </label>
          {creating && (
            <label>
              Repeat passphrase
              <input required minLength={12} name="repeat" type="password" autoComplete="new-password" />
            </label>
          )}
          <p>{creating ? 'Use at least 12 characters.' : 'Use the passphrase you set on this device.'}</p>
          <Button primary type="submit" icon={LockKeyhole}>
            {creating ? 'Save for offline use' : 'Unlock vault'}
          </Button>
        </form>
      )}
      {!creating && (
        <>
          {device.pending > 0 && <p className="t-warn">Photos waiting to sync on this device: {device.pending}.</p>}
          <Button icon={Trash2} onClick={wipe}>
            Remove offline data
          </Button>
        </>
      )}
    </div>
  )
}

function Warranty({ date }) {
  if (!date) return 'Unknown'
  const left = (Date.parse(date) - Date.parse(shopDay.format(new Date()))) / 86400000
  const color = left < 0 ? 'expired' : left <= 90 ? 'soon' : 'active'
  return (
    <span className={'t-warranty t-' + color}>
      {fmtDate(date)} · {color === 'soon' ? 'Ends soon' : color}
    </span>
  )
}

function Equipment({ rig, online, session, busy, savePlates, addPhoto, showPhoto }) {
  const photos = rig.equipment.filter((item) => item.photoId)
  const unsaved = photos.filter((item) => !truck.hasPlate(session, rig.id, item))
  return (
    <section className="t-panel t-stack">
      <div className="t-between">
        <h2>
          Equipment vault <span className="t-count">{rig.equipment.length}</span>
        </h2>
        {session &&
          online &&
          photos.length > 0 &&
          (unsaved.length ? (
            <Button icon={HardDrive} disabled={busy} onClick={() => savePlates(unsaved)}>
              Save plates offline
            </Button>
          ) : (
            <span className="t-good">Plates saved offline</span>
          ))}
      </div>
      {!rig.equipment.length && <p>Choose Edit rig to add an appliance.</p>}
      <div className="t-grid">
        {rig.equipment.map((item) => (
          <article key={item.id} className="t-block t-stack">
            <h3>{item.name}</h3>
            <dl>
              <dt>Model</dt>
              <dd>{[item.brand, item.model].filter(Boolean).join(' ') || 'Unknown'}</dd>
              <dt>Serial</dt>
              <dd>{item.serial || 'Unknown'}</dd>
              <dt>Installed</dt>
              <dd>{fmtDate(item.installed)}</dd>
              <dt>Warranty</dt>
              <dd>
                <Warranty date={item.warranty} />
              </dd>
            </dl>
            <div className="t-actions">
              <Button icon={Camera} aria-label={'Add plate photo for ' + item.name} onClick={() => addPhoto(item)}>
                Add photo
              </Button>
              {item.photoId &&
                (online || truck.hasPlate(session, rig.id, item) ? (
                  <button type="button" className="t-link" onClick={() => showPhoto(item)}>
                    View plate
                  </button>
                ) : (
                  <span>Plate online</span>
                ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function Requests({ rig }) {
  const active = requested()
  useEffect(() => {
    if (active) document.getElementById('t-request')?.scrollIntoView({ block: 'center' })
  }, [active, rig.id])
  return (
    <section className="t-panel t-stack">
      <h2>Service requests</h2>
      {rig.requests.map((req) => (
        <article id={active === req.id ? 't-request' : undefined} className="t-block t-stack" key={req.id}>
          <h3>
            {req.services?.length
              ? req.services.join(' · ')
              : req.kind === 'seasonal'
                ? 'Seasonal checkup'
                : 'Service'}{' '}
            · {req.state}
          </h3>
          {req.scopes?.length > 0 && <p>{req.scopes.join(' · ')}</p>}
          <p>{new Date(req.created).toLocaleString('en-US')}</p>
          <strong>
            {rig.equipment
              .filter((e) => req.equipmentIds.includes(e.id))
              .map((e) => e.name)
              .join(', ')}
          </strong>
          <p>{req.note}</p>
          <div className="t-actions">
            {req.photoIds.map((id, i) => (
              <a rel="noreferrer" target="_blank" href={media(id)} key={id}>
                Photo {i + 1}
              </a>
            ))}
          </div>
        </article>
      ))}
    </section>
  )
}

function Detail({ rig, online, open, session, busy, savePlates }) {
  const membership = rig.membership
  return (
    <div className="t-stack">
      <section className="t-panel t-stack">
        <div className="t-between">
          <div>
            <p>{rig.customer}</p>
            <h1>{rigName(rig)}</h1>
          </div>
          <div className="t-actions t-rig-actions">
            {online && (
              <Button icon={Pencil} onClick={() => open('Edit rig')}>
                Edit rig
              </Button>
            )}
            {online && (
              <Button icon={Link2} onClick={() => open('QuoteIQ')}>
                QuoteIQ
              </Button>
            )}
            <Button primary icon={QrCode} onClick={() => open('QR sticker')}>
              QR sticker
            </Button>
          </div>
        </div>
        <dl>
          <dt>Type</dt>
          <dd>{rig.type || 'Unknown'}</dd>
          <dt>VIN</dt>
          <dd>{rig.vin || 'Unknown'}</dd>
          <dt>Roof</dt>
          <dd>{rig.roof || 'Unknown'}</dd>
          <dt>Battery</dt>
          <dd>{rig.battery || 'Unknown'}</dd>
          <dt>Solar</dt>
          <dd>{rig.solar || 'Unknown'}</dd>
          <dt>Garage ID</dt>
          <dd>{rig.id}</dd>
        </dl>
        {(membership?.enabled || membership?.var) && (
          <div className="t-actions">
            {membership.enabled && (
              <span className="t-plan">
                <ShieldCheck size={17} />
                MMRV Member Plan
              </span>
            )}
            {membership.var && (
              <span className="t-plan t-var">
                <ShieldCheck size={17} />
                VAR
              </span>
            )}
          </div>
        )}
      </section>
      {online && rig.requests.length > 0 && <Requests rig={rig} />}
      <Equipment
        rig={rig}
        online={online}
        session={session}
        busy={busy}
        savePlates={savePlates}
        addPhoto={(item) => open('Add plate photo', item)}
        showPhoto={(item) => open('Data plate', item)}
      />
      <section className="t-panel t-stack t-history">
        <div className="t-between">
          <h2>Service history</h2>
          <small>{online ? (rig.quoteiq ? 'From QuoteIQ' : 'QuoteIQ unlinked') : 'Saved offline'}</small>
        </div>
        {rig.history.map((entry) => (
          <article key={entry.id}>
            <div className="t-between">
              <div>
                <p>{fmtDate(entry.date)}</p>
                <h3>{entry.title}</h3>
              </div>
              {online && (
                <Button icon={FileText} onClick={() => open('Attach PDF', entry)}>
                  Attach PDF
                </Button>
              )}
            </div>
            {entry.summary && <p>{entry.summary}</p>}
            {online &&
              rig.documents
                .filter((doc) => doc.historyId === entry.id)
                .map((doc) => (
                  <a className="t-doc" rel="noreferrer" target="_blank" href={media(doc.id)} key={doc.id}>
                    <FileText size={17} />
                    {doc.kind} · PDF
                  </a>
                ))}
          </article>
        ))}
        {!rig.history.length && <p>No completed work on file yet.</p>}
      </section>
    </div>
  )
}

// Keep the offline snapshot limited to what Mitch uses in the truck.
function offlineCards({ garages }) {
  return garages.map(
    ({
      id,
      customer,
      year,
      make,
      model,
      type,
      vin,
      roof,
      battery,
      solar,
      membership,
      equipment,
      history,
      magicLink,
    }) => ({
      id,
      customer,
      year,
      make,
      model,
      type,
      vin,
      roof,
      battery,
      solar,
      membership,
      equipment,
      history,
      magicLink,
    })
  )
}

function replace(data, rig) {
  return {
    ...data,
    garages: data.garages.some((x) => x.id === rig.id)
      ? data.garages.map((x) => (x.id === rig.id ? rig : x))
      : [...data.garages, rig],
  }
}

export default function Owner() {
  const [mode, setMode] = useState('starting')
  const [data, setData] = useState(null)
  const [device, setDevice] = useState({})
  const [session, setSession] = useState(null)
  const [savedAt, setSavedAt] = useState(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState('')
  const [modal, setModal] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const online = mode === 'online'
  const offline = mode === 'offline'
  function open(title, item) {
    setError('')
    setNotice('')
    // Pin the chosen rig even if the search result order changes on sync.
    setModal({ title, item, rig })
  }
  const close = () => {
    setModal(null)
    setError('')
  }
  const select = (id) => {
    setSelected(id)
    setQuery('')
  }

  function lock(next = 'locked') {
    close()
    select('')
    setData(null)
    setSession(null)
    setMode(next)
    setNotice('')
  }

  async function run(action) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (e) {
      if (e instanceof Denied) {
        lock('denied')
        await truck.deny().catch(() => {})
      } else if (e instanceof Offline) {
        if (session && data) {
          close()
          setData({ garages: offlineCards(data) })
          setMode('offline')
        } else lock('offline')
        setNotice('No connection. Check for unsaved changes before trying again.')
      } else {
        if (!data && !offline) setMode('error')
        setError(e.name === 'QuotaExceededError' ? 'Device storage is full. Make room and try again.' : e.message)
      }
    } finally {
      setDevice(await truck.status().catch(() => ({ unavailable: true })))
      setBusy(false)
      working.current = false
    }
  }

  async function install(next, current) {
    setData(next)
    setMode('online')
    if (current) setSavedAt(await truck.save(current, offlineCards(next)))
  }

  async function refresh(current = session) {
    let next = await api()
    if (current) {
      if (next.email !== current.owner) throw new Denied()
      await truck.flush(current, async (...args) => {
        next = replace(next, await upload(...args))
      })
    }
    if (!selected && requested()) {
      const target = next.garages.find((g) => g.requests.some((r) => r.id === requested()))
      if (target) select(target.id)
      else setNotice('This request could not be found.')
    }
    await install(next, current)
  }

  useEffect(() => {
    run(() => refresh())
  }, [])
  useEffect(() => {
    const reconnect = () => {
      if (!['locked', 'denied'].includes(mode)) run(() => refresh())
    }
    window.addEventListener('online', reconnect)
    window.addEventListener('offline', reconnect)
    return () => {
      window.removeEventListener('online', reconnect)
      window.removeEventListener('offline', reconnect)
    }
  }, [mode, session, data, selected])
  useEffect(() => {
    if (!data) return
    let last = Date.now()
    const activity = () => {
      last = Date.now()
    }
    const check = () => {
      if (!working.current && Date.now() - last >= 900000) lock()
    }
    const timer = setInterval(check, 15000)
    window.addEventListener('pointerdown', activity)
    window.addEventListener('keydown', activity)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pointerdown', activity)
      window.removeEventListener('keydown', activity)
      document.removeEventListener('visibilitychange', check)
    }
  }, [!!data])

  function setup(form) {
    run(async () => {
      const phrase = form.get('phrase')
      if (device.configured) {
        const result = await truck.unlock(phrase, data?.email)
        setSession(result.session)
        setSavedAt(result.savedAt)
        close()
        if (offline) setData({ garages: result.cards })
        else await refresh(result.session)
      } else {
        if (!online || !data?.email) throw Error('Connect and sign in first.')
        if (phrase !== form.get('repeat')) throw Error('Your passphrases don’t match.')
        const result = await truck.create(phrase, data.email, offlineCards(data))
        setSession(result.session)
        setSavedAt(result.savedAt)
        close()
        setNotice('Garage cards saved. Lock the vault when you’re done.')
      }
    })
  }

  function remove() {
    if (!confirm('Erase all offline cards, saved plates and unsent photos on this device?')) return
    run(async () => {
      await truck.wipe()
      setSession(null)
      if (online) close()
      else lock('offline')
    })
  }

  function mutate(path, body) {
    run(async () => {
      const changed = await api(path, body)
      select(changed.id)
      close()
      setNotice(path === '/rotate' ? 'Link replaced. Print a new sticker.' : 'Saved to the garage.')
      await install(replace(data, changed), session)
    })
  }

  function savePlates(items) {
    run(async () => {
      for (const item of items) {
        const photo = await api('/media/' + encodeURIComponent(item.photoId))
        await truck.savePlate(session, rig.id, item, photo)
      }
      setNotice('Plates saved for ' + rigName(rig) + '.')
    })
  }

  function plate(e) {
    e.preventDefault()
    const photo = new FormData(e.currentTarget).get('photo')
    const id = modal.item.id
    run(async () => {
      // Avoid permanently queuing an unreadable file when offline.
      const header = String.fromCharCode(...new Uint8Array(await photo.slice(0, 12).arrayBuffer()))
      const image =
        (photo.type === 'image/jpeg' && header.startsWith('\xff\xd8\xff')) ||
        (photo.type === 'image/png' && header.startsWith('\x89PNG\r\n\x1a\n')) ||
        (photo.type === 'image/webp' && header.startsWith('RIFF') && header.slice(8) === 'WEBP')
      if (!image || photo.size < 12 || photo.size > 5 * 1024 * 1024)
        throw Error('Choose a JPG, PNG or WebP photo up to 5 MB.')
      if (session) {
        await truck.stage(session, modal.rig.id, id, photo)
        close()
        if (!online) {
          setNotice('Photo saved on this device. Keep the vault unlocked to sync when signal returns.')
          return
        }
        await refresh()
      } else {
        const updated = await upload(modal.rig.id, id, photo, crypto.randomUUID())
        close()
        await install(replace(data, updated))
      }
      setNotice('Plate photo saved.')
    })
  }

  const index = useMemo(
    () =>
      data?.garages.map((rig) => ({
        rig,
        text: [rig.customer, rigName(rig), rig.vin, ...rig.equipment.flatMap((x) => [x.model, x.serial])]
          .join(' ')
          .toLowerCase(),
      })) || [],
    [data]
  )
  const matches = index.filter((entry) => entry.text.includes(query.trim().toLowerCase()))
  const rig = (!query && data?.garages.find((g) => g.id === selected)) || matches[0]?.rig
  const deviceLabel = session ? 'Offline settings' : device.configured ? 'Unlock vault' : 'Set up offline'
  const canUnlock = offline && device.configured && !device.denied
  const title = modal?.title

  return (
    <div className="truck">
      <header>
        <div className="t-wrap t-between">
          <div className="t-brand">
            <img src="/shop.svg" alt="Mitch’s Mobile RV Repair" />
            <span>Truck mode</span>
          </div>
          {data?.demo && <a href="/">Guest demo</a>}
          <div className="t-actions">
            {data && (
              <>
                <Button icon={RefreshCw} disabled={busy} onClick={() => run(() => refresh())}>
                  {busy ? 'Working…' : 'Sync'}
                </Button>
                {!device.unavailable && (
                  <Button icon={HardDrive} disabled={busy} onClick={() => open(deviceLabel)}>
                    {deviceLabel}
                  </Button>
                )}
                <Button icon={LockKeyhole} disabled={busy} onClick={() => lock()}>
                  Lock
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="t-wrap t-stack">
        {data && (
          <div className="t-actions">
            {online ? (
              <span className="t-good">
                <Wifi size={16} />
                Online
              </span>
            ) : (
              <span className="t-warn">
                <CloudOff size={16} />
                Offline
              </span>
            )}
            {session && <span>Cards saved {new Date(savedAt).toLocaleString('en-US')}</span>}
            {online && device.configured && !session && <span>Unlock the vault to refresh offline cards.</span>}
            {device.pending > 0 && (
              <span className="t-warn" role="status">
                Waiting to sync: {device.pending} {device.pending === 1 ? 'photo' : 'photos'}
              </span>
            )}
            {device.unavailable && <span className="t-warn">Offline storage is unavailable on this device.</span>}
          </div>
        )}
        {!modal && notice && (
          <p className="t-message" role="status">
            {notice}
          </p>
        )}
        {!modal && error && (
          <p className="t-warn" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          <section className="t-panel t-stack t-gate">
            <LockKeyhole size={28} />
            <h1>
              {
                {
                  starting: 'Opening the garage…',
                  denied: 'Sign in with Cloudflare Access',
                  locked: 'Garage locked',
                  offline: 'No signal',
                  error: 'Garage unavailable',
                }[mode]
              }
            </h1>
            {mode === 'locked' && <p>Cards are hidden. Cloudflare Access may still be signed in on this device.</p>}
            {canUnlock && (
              <Button primary icon={HardDrive} onClick={() => open(deviceLabel)}>
                Unlock vault
              </Button>
            )}
            {offline && !canUnlock && <p>Connect to the internet and sign in to access this garage.</p>}
            {mode !== 'starting' && (
              <Button
                disabled={busy}
                onClick={() => (mode === 'denied' ? location.reload() : run(() => refresh()))}
              >
                {mode === 'denied' ? 'Sign in again' : 'Check online access'}
              </Button>
            )}
          </section>
        ) : (
          <div className="t-layout">
            <aside className="t-panel">
              <div className="t-between">
                <h2>Guest rigs</h2>
                {online && (
                  <Button icon={Plus} onClick={() => open('Add rig')}>
                    Add rig
                  </Button>
                )}
              </div>
              <label className="t-search">
                <Search size={18} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search rigs"
                  placeholder="Name, rig, VIN or serial"
                />
              </label>
              <div className="t-results">
                {matches.slice(0, 50).map(({ rig: entry }) => (
                  <button key={entry.id} aria-current={rig === entry} onClick={() => select(entry.id)}>
                    <span>
                      <strong>{entry.customer}</strong>
                      {rigName(entry)}
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {matches.length > 50 && <p>Showing 50 of {matches.length}. Keep typing to narrow the list.</p>}
              </div>
            </aside>
            {rig ? (
              <Detail rig={rig} online={online} open={open} session={session} busy={busy} savePlates={savePlates} />
            ) : (
              <p className="t-panel">{query ? 'No rigs found. Try another search.' : 'No guest rigs yet.'}</p>
            )}
          </div>
        )}
      </main>
      <footer className="t-footer">
        <div className="t-wrap t-between">
          <a href="tel:+19038653518">
            <Phone size={16} />
            (903) 865-3518
          </a>
          <a href="https://www.mmrvrepairs.com/" target="_blank" rel="noreferrer">
            www.mmrvrepairs.com
          </a>
        </div>
      </footer>
      {modal && (
        <Modal title={title} close={close} busy={busy} error={error}>
          {['Edit rig', 'Add rig'].includes(title) && (
            <Editor
              rig={title === 'Edit rig' ? modal.rig : undefined}
              submit={(payload) => mutate('/rig', payload)}
            />
          )}
          {title === 'Attach PDF' && (
            <AttachDocument rig={modal.rig} entry={modal.item} submit={(payload) => mutate('/document', payload)} />
          )}
          {title === 'QuoteIQ' && <QuoteIQ rig={modal.rig} submit={(payload) => mutate('/quoteiq', payload)} />}
          {title === 'QR sticker' && (
            <Sticker rig={modal.rig} online={online} rotate={() => mutate('/rotate', { id: modal.rig.id })} />
          )}
          {title === deviceLabel && <Device device={device} session={session} onSubmit={setup} wipe={remove} />}
          {title === 'Data plate' &&
            (online ? (
              <img src={media(modal.item.photoId)} alt={modal.item.name + ' data plate'} />
            ) : (
              <OfflinePlate session={session} rig={modal.rig} item={modal.item} />
            ))}
          {title === 'Add plate photo' && <PlateForm item={modal.item} submit={plate} />}
        </Modal>
      )}
    </div>
  )
}
