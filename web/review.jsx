// This entry has no credentials, garage data, storage, or network API.
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Wrench, ChevronRight, ClipboardCheck, Hammer, Activity } from 'lucide-react'
import Garage, { Progress } from './Garage'
import { Plan } from './Plan'
import './app.css'
import './brand.css'
import './review.css'

const levels = ['Regular', 'Member', 'VAR']
function Review() {
  const [tier, setTier] = useState(0)
  const card = {
    review: true,
    customer: '',
    equipment: [],
    history: [],
    documents: [],
    jobs: [],
    billing: [],
    membership: { enabled: tier === 1, var: tier === 2 },
  }
  function Overview({ open }) {
    return (
      <>
        <div className="overview review-grid">
          <section className="panel review-menu">
            <div className="between">
              <h2>
                <Wrench />
                What do you need?
              </h2>
              <div className="price-choice" role="group" aria-label="Preview pricing">
                {levels.map((name, i) => (
                  <button key={name} aria-pressed={i === tier} onClick={() => setTier(i)}>
                    {name}
                  </button>
                ))}
              </div>
            </div>
            <button onClick={() => open('request')}>
              <ClipboardCheck />
              <div>
                <h3>Maintenance &amp; Checkups</h3>
                <p>A/C cleaning, roof seals, tank jetting and more</p>
              </div>
              <ChevronRight />
            </button>
            <button onClick={() => open('repairs')}>
              <Hammer />
              <div>
                <h3>Repairs &amp; Installs</h3>
                <p>Appliance trouble, replacements, solar and lithium</p>
              </div>
              <ChevronRight />
            </button>
            <small>Choose a rate to preview a request. Nothing goes to the shop.</small>
          </section>
          <Plan card={card} open={open} />
        </div>
        <section className="panel preview-progress">
          <h2>
            <Activity />
            Service status
          </h2>
          <p>When you have an active job, you can follow it here.</p>
          <Progress index={-1} />
        </section>
      </>
    )
  }
  return <Garage card={card} reviewOverview={Overview} />
}
createRoot(document.getElementById('root')).render(<Review />)
