import { useId, useRef, useState } from 'react'
import {
  Camera,
  Caravan,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Droplets,
  Flame,
  Leaf,
  Send,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trash2,
  Waves,
  Wrench,
  X,
} from 'lucide-react'
import { installs, labor, maintenance, selection, serviceOptions, topics } from '../src/catalog'
import { sendRequest } from './api'
import './request.css'

const icons = [Snowflake, Flame, ShieldCheck, Waves, Droplets, Leaf, Sparkles]
const tabs = ['Maintenance & Checkups', 'Repairs & Installs']
const toggle = (items, id) => (items.includes(id) ? items.filter((i) => i !== id) : [...items, id])

function Rates({ option, member }) {
  const { price, unit, member: discount } = option
  if (!price) return null
  return (
    <span className="rq-prices">
      {discount && member ? (
        <>
          <b className="rq-member">${discount} member</b>
          <span>${price} regular</span>
        </>
      ) : (
        <>
          <b>
            ${price}
            {unit}
          </b>
          {discount && <span>${discount} member</span>}
        </>
      )}
    </span>
  )
}
function Option({ option, title = option.label, description, icon: Icon, ids, member, choose }) {
  const selected = ids.includes(option.id)
  const detail = useId()
  return (
    <button
      type="button"
      className="rq-option"
      aria-label={title}
      aria-describedby={detail}
      aria-pressed={selected}
      onClick={() => choose(option.id)}
    >
      {Icon && <Icon className="rq-icon" size={20} />}
      <span className="rq-text">
        <strong>{title}</strong>
        <span id={detail}>
          {description && <span className="rq-description">{description}</span>}
          <span className="rq-rate-row">
            {title !== option.name && <span className="rq-map">{option.name}</span>}
            <Rates option={option} member={member} />
          </span>
        </span>
      </span>
      <span className="rq-box">{selected && <Check size={15} />}</span>
    </button>
  )
}

function Maintenance(props) {
  return maintenance.map(({ label, description, options }, i) => {
    const Icon = icons[i]
    if (options.length === 1)
      return (
        <Option key={label} title={label} description={description} option={options[0]} icon={Icon} {...props} />
      )
    return (
      <section key={label} className="rq-group">
        <h3>
          <Icon size={20} className="rq-icon" />
          {label}
        </h3>
        <p>{description}</p>
        {options.map((option) => (
          <Option key={option.id} option={option} {...props} />
        ))}
      </section>
    )
  })
}

function Repairs({ card, items, equip, ...props }) {
  const rate = labor(card.membership)
  const tier = card.membership?.var ? 'VAR' : props.member ? 'Member' : 'Regular'
  return (
    <>
      <section className="rq-repairs">
        <h3>What’s acting up?</h3>
        <div className="rq-chips">
          {card.equipment.map((e) => (
            <button type="button" key={e.id} aria-pressed={items.includes(e.id)} onClick={() => equip(e.id)}>
              {items.includes(e.id) && <Check size={14} />}
              {e.name}
            </button>
          ))}
          {topics
            .filter((o) => !o.fallback || !card.equipment.length)
            .map((o) => (
              <button
                type="button"
                key={o.id}
                aria-pressed={props.ids.includes(o.id)}
                onClick={() => props.choose(o.id)}
              >
                {props.ids.includes(o.id) && <Check size={14} />}
                {o.label}
              </button>
            ))}
        </div>
        <div className="rq-labor">
          <strong>General Repair</strong>
          <strong>
            {tier} · ${Number.isInteger(rate) ? rate : rate.toFixed(2)}/hr
          </strong>
          <p>$75 service call within 45 miles, then $1 per mile past 45.</p>
        </div>
      </section>
      <h3>Installs &amp; replacements</h3>
      {installs.map((option) => (
        <Option key={option.id} option={option} {...props} />
      ))}
    </>
  )
}
function ServiceTabs({ tab, change, prefix }) {
  const buttons = useRef([])
  function navigate(e) {
    const next = { ArrowRight: 1 - tab, ArrowLeft: 1 - tab, Home: 0, End: 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    change(next)
    buttons.current[next].focus()
  }
  return (
    <div className="rq-tabs" role="tablist" aria-label="Service type" onKeyDown={navigate}>
      {tabs.map((name, i) => {
        const Icon = i === 0 ? ClipboardCheck : Wrench
        return (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === tab}
            ref={(el) => {
              buttons.current[i] = el
            }}
            tabIndex={i === tab ? 0 : -1}
            id={prefix + '-tab' + i}
            aria-controls={prefix + '-panel' + i}
            onClick={() => change(i)}
          >
            <Icon size={17} />
            {name}
          </button>
        )
      })}
    </div>
  )
}
export default function RequestForm({ card, initial, close, busy, setBusy, repairTab = false }) {
  const [tab, setTab] = useState(initial || repairTab ? 1 : 0)
  const [items, setItems] = useState(initial ? [initial.id] : [])
  const [ids, setIds] = useState([])
  const [note, setNote] = useState('')
  const [files, setFiles] = useState([])
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const key = useRef(crypto.randomUUID())
  const form = useRef()
  const summary = useRef()
  const prefix = useId()
  const review = card.review === true
  const count = ids.length + items.length
  const selected = selection(ids, items)
  const equip = (id) => {
    setItems((prev) => toggle(prev, id))
    setError('')
  }
  const choose = (id) => {
    setIds((prev) => toggle(prev, id))
    setError('')
  }
  const options = { ids, member: !!card.membership?.enabled, choose }
  function change(next) {
    setTab(next)
    form.current.closest('dialog')?.scrollTo(0, 0)
  }
  function attach(e) {
    const next = [...files, ...e.target.files]
    e.target.value = ''
    if (next.length > 3) return setError('Choose up to three photos.')
    if (next.some((f) => f.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)))
      return setError('Use JPEG, PNG or WebP photos up to 5 MB each.')
    setFiles(next)
    setError('')
  }
  async function submit(e) {
    e.preventDefault()
    if (!selected) return setError('Choose a service or tap an appliance first.')
    if (busy) return
    if (review) {
      setResult({ state: 'preview' })
      return
    }
    setBusy(true)
    setError('')
    try {
      setResult(await sendRequest(key.current, ids, items, note, files))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  if (result)
    return (
      <div className="receipt" role="status">
        <CheckCircle2 size={42} />
        <h3>
          {review
            ? 'Request preview'
            : card.demo
              ? 'Sample request saved'
              : result.state === 'sent'
                ? 'June has your request'
                : 'Request saved'}
        </h3>
        <p>
          {review
            ? 'Nothing was sent. Your selections would go to June for review.'
            : card.demo
              ? 'You can see it in Truck mode. Nothing went to the shop.'
              : result.state === 'sent'
                ? 'Thanks for the details. Your appointment date is still open.'
                : 'It’s waiting to reach June. No need to send it again.'}
        </p>
        {review && (
          <section className="rq-preview">
            <strong>QuoteIQ services</strong>
            {selected.services.map((name) => (
              <p key={name}>{name}</p>
            ))}
            {selected.scopes.map((name) => (
              <small key={name}>{name}</small>
            ))}
            {card.equipment
              .filter((e) => items.includes(e.id))
              .map((e) => (
                <small key={e.id}>{e.name}</small>
              ))}
          </section>
        )}
        <button className="btn primary" onClick={close}>
          Done
        </button>
      </div>
    )
  return (
    <form ref={form} className="rq-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        <p className="rig-name">
          <Caravan size={20} />
          {review ? 'Service preview' : [card.year, card.make, card.model].join(' ')}
        </p>
        <ServiceTabs tab={tab} change={change} prefix={prefix} />
        {tabs.map((label, i) => (
          <div
            role="tabpanel"
            key={label}
            className="rq-choices"
            hidden={tab !== i}
            id={prefix + '-panel' + i}
            aria-labelledby={prefix + '-tab' + i}
          >
            {i === 0 ? (
              <Maintenance {...options} />
            ) : (
              <Repairs card={card} equip={equip} items={items} {...options} />
            )}
          </div>
        ))}
        <section ref={summary} className="rq-summary">
          {count > 0 && (
            <>
              <h3>Your selections</h3>
              <div className="rq-chips">
                {serviceOptions
                  .filter((o) => ids.includes(o.id))
                  .map((o) => (
                    <button aria-label={'Remove ' + o.label} type="button" key={o.id} onClick={() => choose(o.id)}>
                      {o.label}
                      <X size={14} />
                    </button>
                  ))}
                {card.equipment
                  .filter((e) => items.includes(e.id))
                  .map((e) => (
                    <button aria-label={'Remove ' + e.name} type="button" key={e.id} onClick={() => equip(e.id)}>
                      {e.name}
                      <X size={14} />
                    </button>
                  ))}
              </div>
            </>
          )}
          {!review && (
            <>
              <label>
                Anything Mitch should know?
                <textarea
                  rows="3"
                  value={note}
                  maxLength={1200}
                  placeholder="A few details help Mitch know what to bring."
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              {files.length < 3 && (
                <label className="attach">
                  <Camera size={20} />
                  Add photos ({files.length}/3)<small>Up to 5 MB each</small>
                  <input type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={attach} />
                </label>
              )}
              {files.map((f, i) => (
                <button
                  className="file"
                  type="button"
                  key={i}
                  onClick={() => setFiles(files.filter((_, j) => i !== j))}
                >
                  <Trash2 size={16} />
                  Remove {f.name}
                </button>
              ))}
            </>
          )}
        </section>
        <div className="rq-actions">
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <p>
            {review
              ? 'Preview only. Nothing will be sent.'
              : card.demo
                ? 'Sample only. Nothing goes to the shop.'
                : 'June will review this before scheduling.'}
          </p>
          <div>
            <button
              type="button"
              className="rq-jump"
              onClick={() => summary.current.scrollIntoView({ block: 'center' })}
            >
              <span aria-live="polite">{count} selected</span>
              <ChevronDown size={16} />
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {!review && <Send />}
              {busy ? 'Sending…' : review ? 'Review request' : 'Send request'}
            </button>
          </div>
        </div>
      </fieldset>
    </form>
  )
}
