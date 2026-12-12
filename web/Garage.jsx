import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BatteryCharging,
  Blinds,
  Box,
  CalendarCheck,
  CalendarDays,
  Camera,
  Caravan,
  Check,
  Phone,
  ChevronDown,
  ChevronRight,
  CircleCheckBig,
  Download,
  Droplets,
  ExternalLink,
  FileText,
  Flame,
  FolderOpen,
  History,
  LayoutGrid,
  LockKeyhole,
  LogOut,
  Package,
  ReceiptText,
  Refrigerator,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Snowflake,
  SolarPanel,
  Wrench,
  X,
} from 'lucide-react'
import { getFile } from './api'
import RequestForm from './RequestForm'
import { Plan, PlanDetails } from './Plan'

const pages = [
  ['Overview', LayoutGrid],
  ['Equipment', Box],
  ['Service history', History],
  ['Documents', FolderOpen],
]
const stages = [
  ['Booked', CalendarCheck],
  ['Parts Ordered', Package],
  ['Ready to Schedule', CalendarDays],
  ['In Progress', Wrench],
  ['Complete', Check],
]
const icons = {
  ac: Snowflake,
  fridge: Refrigerator,
  water: Droplets,
  furnace: Flame,
  power: BatteryCharging,
  solar: SolarPanel,
  leveling: SlidersHorizontal,
  awning: Blinds,
  other: Box,
}
const shopDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago' }).format(new Date())
const date = (value) =>
  value
    ? new Date(value + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'Not on file'
const dollars = (cents) => (cents / 100).toLocaleString('en-US', { currency: 'USD', style: 'currency' })
const fullName = (c) => (c.review ? 'My RV garage' : [c.year, c.make, c.model].join(' '))

function Header({ card, page, visit, open, exit }) {
  const [menu, setMenu] = useState(false)
  const names = card.customer.split(/\s+/)
  const user = useRef()
  useEffect(() => {
    const outside = (e) => {
      if (!user.current.contains(e.target) || e.key === 'Escape') setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', outside)
    }
  }, [])
  return (
    <header className="mast">
      <div className="wrap topbar">
        <button className="logo" onClick={() => visit(0)} aria-label="Mitch’s Mobile RV Repair home">
          <img src="/shop.svg" alt="Mitch’s Mobile RV Repair" />
        </button>
        <nav aria-label="Garage">
          {pages.map(([label, Icon], i) => (
            <button key={i} onClick={() => visit(i)} aria-current={page === i ? 'page' : undefined}>
              <Icon size={18} />
              {label}
            </button>
          ))}
        </nav>
        <div className="user" ref={user}>
          <a className="call" href="tel:+19038653518">
            <Phone size={16} /> (903) 865-3518
          </a>
          {card.review ? (
            <span className="review-tag">Preview</span>
          ) : (
            <>
              <button
                className="account"
                onClick={() => setMenu(!menu)}
                aria-expanded={menu}
                aria-label="Guest menu"
              >
                <span className="avatar">
                  {names
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()}
                </span>
                <span>
                  {names[0]} {names.length > 1 ? names.at(-1)[0] + '.' : ''}
                </span>
                <ChevronDown size={16} />
              </button>
              {menu && (
                <div className="popover">
                  <strong>{card.customer}</strong>
                  <button
                    onClick={() => {
                      setMenu(false)
                      open('rig')
                    }}
                  >
                    <Caravan />
                    Rig details
                  </button>
                  {card.membership && (
                    <button
                      onClick={() => {
                        setMenu(false)
                        open('plan')
                      }}
                    >
                      <BadgeCheck />
                      My membership
                    </button>
                  )}
                  {card.demo && (
                    <a href="/owner">
                      <Wrench />
                      Truck mode
                    </a>
                  )}
                  <button onClick={exit}>
                    <LogOut />
                    Close garage
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  )
}

function Hero({ card: c, open }) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow">
          <Caravan size={21} />
          {c.review ? 'On-site RV service · East Texas' : 'My RV garage'}
        </div>
        <h1>
          {c.review ? (
            <>
              My RV <span>Garage</span>
            </>
          ) : (
            <>
              {c.year} {c.make}
              <br />
              <span>{c.model}</span>
            </>
          )}
        </h1>
        {c.review && <p>Check on a job, look up a part or tell us what’s acting up.</p>}
        <div className="actions">
          <button className="btn primary" onClick={() => open('request')}>
            <Wrench />
            Request service
          </button>
          <button className="btn light" onClick={() => open(c.review ? 'plan' : 'rig')}>
            {c.review ? 'Member plan' : 'Rig details'}
            <ChevronRight />
          </button>
        </div>
      </div>
    </section>
  )
}

export function Progress({ index }) {
  return (
    <ol className={'stepper step-' + index} aria-label="Job progress">
      {stages.map(([label, Icon], i) => (
        <li
          key={i}
          className={i < index ? 'past' : i === index ? 'current' : ''}
          aria-current={i === index ? 'step' : undefined}
        >
          <span>{i < index ? <Check /> : <Icon />}</span>
          <b>{label}</b>
        </li>
      ))}
    </ol>
  )
}
function Job({ job, open, card }) {
  const index = stages.findIndex(([name]) => name === job?.stage)
  const stale = card.asOf && Date.now() - Date.parse(card.asOf) > 86400000
  return (
    <article className="panel work">
      <div className="between">
        <h2>
          <Activity />
          Service status
        </h2>
        {job && (
          <button className="link" onClick={() => open('job', job)}>
            View details
            <ChevronRight />
          </button>
        )}
      </div>
      {job ? (
        <>
          <div className="job-title">
            <strong>{job.title}</strong>
            <span className={'pill stage s' + index}>{job.stage}</span>
          </div>
          <Progress index={index} />
          {stale && <small>Last shop update {date(card.asOf.slice(0, 10))}</small>}
        </>
      ) : (
        <p>No active jobs right now. If something’s acting up, send us a service request.</p>
      )}
    </article>
  )
}

function Invoice({ bill, open }) {
  return (
    <article className="panel invoice">
      <div className="between">
        <h2>
          <ReceiptText />
          Open {bill?.kind.toLowerCase() || 'balance'}
        </h2>
        {bill && <span className="invoice-id">#{bill.id.replace(/^(INV|EST)-/, '')}</span>}
      </div>
      {bill ? (
        <>
          <div>
            <div className="amount">{dollars(bill.amountCents)}</div>
            <p>{bill.title}</p>
          </div>
          {bill.url ? (
            <a className="btn outline" href={bill.url} target="_blank" rel="noopener noreferrer">
              {bill.kind === 'Estimate' ? 'Review & approve' : 'View & pay'} in QuoteIQ
              <ArrowUpRight />
            </a>
          ) : (
            <button className="btn outline" onClick={() => open('invoice', bill)}>
              {bill.kind === 'Estimate' ? 'Review & approve' : 'View & pay'} in QuoteIQ
              <ArrowUpRight />
            </button>
          )}
        </>
      ) : (
        <p>There’s no open invoice or estimate here.</p>
      )}
    </article>
  )
}

function coverage(e) {
  if (!e.warranty) return ['neutral', 'No warranty on file']
  const days = (Date.parse(e.warranty) - Date.parse(shopDay())) / 86400000
  if (days < 0) return ['red', 'Expired']
  if (days <= 90)
    return ['amber', days === 0 ? 'Expires today' : 'Expires in ' + days + (days === 1 ? ' day' : ' days')]
  return ['green', 'Under warranty']
}
function Warranty({ item }) {
  const [color, label] = coverage(item)
  return <span className={'pill ' + color}>{label}</span>
}
function SymbolBox({ item }) {
  const Icon = icons[item.category] || Box
  return (
    <span className={'symbol ' + item.category}>
      <Icon size={26} />
    </span>
  )
}
function Equipment({ card, open, preview, visit }) {
  const [query, setQuery] = useState('')
  const items = card.equipment
  const filtered = items.filter((e) =>
    [e.name, e.model, e.brand, e.serial].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  )
  return (
    <section className="equipment">
      {preview ? (
        <div className="section-head between">
          <h2>
            Equipment vault <span className="count">{items.length}</span>
          </h2>
          <button className="link" onClick={() => visit(1)}>
            View all
            <ArrowRight />
          </button>
        </div>
      ) : (
        <label className="search">
          <Search size={20} />
          <input
            type="search"
            placeholder="Search by name, model or serial number"
            aria-label="Search equipment"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="equipment-grid">
        {(preview ? items.slice(0, 4) : filtered).map((e) => (
          <button className="unit" key={e.id} onClick={() => open('item', e)}>
            <SymbolBox item={e} />
            <div>
              <h3>{e.name}</h3>
              <p>
                {e.brand} {e.model}
              </p>
            </div>
            <ChevronRight size={17} />
            <Warranty item={e} />
          </button>
        ))}
      </div>
      {!items.length ? (
        <p>No equipment on file yet.</p>
      ) : !preview && !filtered.length ? (
        <p>No matches. Try a different model or serial number.</p>
      ) : null}
    </section>
  )
}

function DownloadFile({ file }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false)
  async function download() {
    setBusy(true)
    setError(false)
    try {
      const url = await getFile(file.id)
      const a = document.createElement('a')
      a.href = url
      a.download = file.title + '.pdf'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button className="download" onClick={download} disabled={busy}>
      <FileText />
      <span>
        <strong>{file.title}</strong>
        <small>
          {error
            ? 'Could not download. Tap to retry.'
            : busy
              ? 'Opening PDF…'
              : file.kind + ' · ' + date(file.date) + ' · PDF'}
        </small>
      </span>
      <Download />
    </button>
  )
}
function Timeline({ card, preview, visit }) {
  return (
    <section className="panel timeline">
      {preview && (
        <div className="between">
          <h2>
            <History />
            Service history
          </h2>
          <button className="link" onClick={() => visit(2)}>
            View all
            <ArrowRight />
          </button>
        </div>
      )}
      {(preview ? card.history.slice(0, 2) : card.history).map((h) => (
        <div className="event" key={h.id}>
          <CircleCheckBig />
          <div>
            <small>{date(h.date)}</small>
            <h3>{h.title}</h3>
            {!preview && (
              <>
                <p>{h.summary}</p>
                {card.documents
                  .filter((d) => d.historyId === h.id)
                  .map((f) => (
                    <DownloadFile key={f.id} file={f} />
                  ))}
              </>
            )}
          </div>
        </div>
      ))}
      {!card.history.length && <p>Completed work will show up here.</p>}
    </section>
  )
}
function Facts({ facts }) {
  return (
    <dl className="facts">
      {Object.entries(facts).map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value || 'Not on file'}</dd>
        </div>
      ))}
    </dl>
  )
}
function Plate({ item }) {
  const [url, setUrl] = useState(),
    [error, setError] = useState(false)
  useEffect(() => {
    let active = true,
      photo
    getFile(item.photoId)
      .then((src) => {
        photo = src
        if (active) setUrl(src)
        else URL.revokeObjectURL(src)
      })
      .catch(() => setError(true))
    return () => {
      active = false
      if (photo) URL.revokeObjectURL(photo)
    }
  }, [item])
  return (
    <div className="plate">
      <h3>
        <Camera size={18} /> Data plate
      </h3>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer">
          <img src={url} alt={item.name + ' data plate'} />
        </a>
      ) : (
        <p>{error ? 'Could not load this photo.' : 'Loading photo…'}</p>
      )}
    </div>
  )
}

function Overlay({ modal: { type, item }, open, card: c, close }) {
  const dialog = useRef()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  const title = {
    rig: 'Rig details',
    item: item?.name,
    job: 'Service details',
    invoice: 'Open ' + item?.kind?.toLowerCase(),
    request: 'Request service',
    repairs: 'Request service',
    plan: 'Membership',
  }[type]
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className={'guest-dialog dialog-' + type}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === dialog.current) close()
      }}
    >
      <div className="dialog-body">
        <div className="between dialog-title">
          <h2>{title}</h2>
          <button aria-label="Close" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        {type === 'rig' && (
          <>
            <h3>{fullName(c)}</h3>
            <Facts
              facts={{
                Year: c.year,
                Make: c.make,
                Model: c.model,
                Type: c.type,
                VIN: c.vin,
                Roof: c.roof,
                Battery: c.battery,
                Solar: c.solar,
              }}
            />
            {c.membership && (
              <button className="link" onClick={() => open('plan')}>
                <ShieldCheck />
                {c.membership.var ? 'VAR' : 'MMRV Member Plan'}
                <ChevronRight />
              </button>
            )}
          </>
        )}
        {type === 'item' && (
          <>
            <div className="between">
              <SymbolBox item={item} />
              <Warranty item={item} />
            </div>
            <Facts
              facts={{
                Brand: item.brand,
                'Model #': item.model,
                'Serial #': item.serial,
                Installed: date(item.installed),
                'Warranty ends': date(item.warranty),
              }}
            />
            {item.photoId && <Plate item={item} />}
            <button className="btn primary" onClick={() => open('request', item)}>
              <Wrench />
              Request service
            </button>
          </>
        )}
        {type === 'job' && (
          <>
            <h3>{item.title}</h3>
            <p>{item.detail}</p>
            <ol className="stage-list">
              {stages.map(([label, Icon], i) => (
                <li key={label} className={i <= stages.findIndex(([s]) => s === item.stage) ? 'done' : ''}>
                  <Icon />
                  <strong>{label}</strong>
                  <small>{item.dates[i] ? date(item.dates[i]) : ''}</small>
                </li>
              ))}
            </ol>
            <small>Updated {date(item.updated.slice(0, 10))}</small>
          </>
        )}
        {type === 'invoice' && (
          <>
            <h3>{item.title}</h3>
            <Facts facts={{ [item.kind]: item.id, Date: date(item.date), Amount: dollars(item.amountCents) }} />
            <p>
              {c.demo
                ? 'This is a sample. A live garage opens the shop’s QuoteIQ link for payment or approval.'
                : 'The shop hasn’t added a QuoteIQ link yet.'}
            </p>
          </>
        )}
        {type === 'plan' && <PlanDetails card={c} open={open} />}
        {(type === 'request' || type === 'repairs') && (
          <RequestForm
            repairTab={type === 'repairs'}
            card={c}
            initial={item}
            busy={busy}
            setBusy={setBusy}
            close={close}
          />
        )}
      </div>
    </dialog>
  )
}

export default function Garage({ card, exit, warning, reviewOverview: ReviewOverview }) {
  const [page, setPage] = useState(0),
    [modal, setModal] = useState()
  function open(type, item) {
    setModal({ type, item })
  }
  function visit(next) {
    setPage(next)
    window.scrollTo(0, 0)
  }
  const sections = { card, open, visit }
  return (
    <div className="guest">
      <Header {...sections} page={page} exit={exit} />
      <main className="wrap content">
        {warning && (
          <p className="warn" role="alert">
            {warning}
          </p>
        )}
        {!page ? (
          <>
            <Hero card={card} open={open} />
            {ReviewOverview ? (
              <ReviewOverview open={open} />
            ) : (
              <>
                <div className="overview">
                  <div className="stack">
                    {(card.jobs.length ? card.jobs : [null]).map((job) => (
                      <Job key={job?.id || 0} job={job} card={card} open={open} />
                    ))}
                  </div>
                  <div className="stack">
                    {(card.billing.length ? card.billing : [null]).map((b) => (
                      <Invoice key={b?.id || 0} bill={b} open={open} />
                    ))}
                  </div>
                </div>
                <Equipment {...sections} preview />
                <div className={card.membership ? 'overview' : 'wide'}>
                  <Timeline {...sections} preview />
                  {card.membership && <Plan card={card} open={open} />}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <div className="between page-title">
              <div>
                <small>{fullName(card)}</small>
                <h1>{page === 1 ? 'Equipment vault' : pages[page][0]}</h1>
              </div>
              <button className="btn primary" onClick={() => open('request')}>
                <Wrench />
                Request service
              </button>
            </div>
            {page === 1 && <Equipment {...sections} />}
            {page === 2 && <Timeline {...sections} />}
            {page === 3 && (
              <section className="panel docs">
                {card.documents.map((d) => (
                  <DownloadFile key={d.id} file={d} />
                ))}
                {!card.documents.length && <p>Your reports and diagrams will show up here.</p>}
              </section>
            )}
          </>
        )}
        <footer>
          <div className="shop-contact">
            <img src="/mark.jpg" alt="Mitch’s Mobile RV Repair" width="60" height="60" />
            <div>
              <a href="tel:+19038653518">(903) 865-3518</a>
              <a target="_blank" rel="noreferrer" href="https://www.mmrvrepairs.com/">
                www.mmrvrepairs.com
              </a>
            </div>
          </div>
          <span>
            <LockKeyhole size={15} />
            {card.review ? 'Preview only' : 'Private garage'}
            {card.demo ? ' · Sample data' : ''}
          </span>
          {card.demo && (
            <a href="/owner">
              Truck mode
              <ExternalLink size={15} />
            </a>
          )}
        </footer>
      </main>
      {modal && <Overlay key={modal.type} modal={modal} card={card} open={open} close={() => setModal()} />}
    </div>
  )
}
