import { BadgeCheck, ChevronRight, ShieldCheck, Wrench, Truck } from 'lucide-react'
import { serviceOptions } from '../src/catalog'

const memberRates = [
  ['ac-first', 'A/C Deep Clean (1st unit)'],
  ['ac-extra', 'A/C Add-on unit'],
  ['winter', 'Winterization'],
  ['water-inspect', 'Water Heater Drain & Inspect'],
  ['spring', 'Spring Bloom Checkup'],
].map(([id, label]) => ({ ...serviceOptions.find((o) => o.id === id), label }))

export function Plan({ card, open }) {
  const veteran = card.membership?.var
  const varOnly = veteran && !card.membership?.enabled
  return (
    <section className="panel plan">
      <div className="between">
        <h2>
          <BadgeCheck />
          {varOnly ? 'VAR' : 'MMRV Member Plan'}
        </h2>
        {veteran && !varOnly && <span className="pill s0">VAR</span>}
      </div>
      <p>
        {varOnly
          ? 'Veterans, Active Duty & First Responders'
          : 'One simple plan for weekend campers & full-timers alike'}
      </p>
      <div className="plan-price">
        {varOnly ? '$39' : '$119'}
        <small>/yr{!varOnly ? ' · about $9.92/mo' : ''}</small>
      </div>
      <ul>
        <li>
          <Wrench size={17} />
          {veteran ? '$127.50/hr VAR' : '$135/hr member'} labor
        </li>
        <li>
          <Truck size={17} />
          {veteran
            ? '$39 off the first ticket. No free service-call bank.'
            : 'Free $75 trip on every 4th paid visit'}
        </li>
      </ul>
      <button className="btn outline" onClick={() => open('plan')}>
        View member pricing
        <ChevronRight />
      </button>
    </section>
  )
}

export function PlanDetails({ card, open }) {
  const veteran = card.membership?.var
  return (
    <section className="brochure">
      <div className="plan-lead">
        <div className="between">
          <h3>MMRV Member Plan</h3>
          {card.membership?.enabled && !card.review && <span className="pill green">Member</span>}
        </div>
        <p>One simple plan for weekend campers &amp; full-timers alike</p>
        <div className="plan-price">
          $119<small>/yr · about $9.92/mo</small>
        </div>
      </div>
      <p>
        <b>$135/hr member labor</b> saves $15/hr off the regular $150/hr rate.
      </p>
      <p>
        <b>Free $75 service call</b> on every 4th paid visit. Trip only. Labor and parts are separate.
      </p>
      <h3>Member maintenance pricing</h3>
      <table>
        <thead>
          <tr>
            <th>Service</th>
            <th>Regular</th>
            <th>Member</th>
            <th>Save</th>
          </tr>
        </thead>
        <tbody>
          {memberRates.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.label}</th>
              <td>{'$' + r.price}</td>
              <td>
                <b>{'$' + r.member}</b>
              </td>
              <td>{'$' + (r.price - r.member)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="var-section">
        <h3>
          <ShieldCheck size={19} />
          VAR · $39/yr{veteran && !card.review && <span className="pill s0">VAR member</span>}
        </h3>
        <p>
          <b>Veterans, Active Duty &amp; First Responders</b>
        </p>
        <p>$127.50/hr labor and $39 off the first ticket. No free service-call bank.</p>
      </div>
      <button className="btn primary" onClick={() => open('request')}>
        <Wrench />
        Request service
      </button>
    </section>
  )
}
