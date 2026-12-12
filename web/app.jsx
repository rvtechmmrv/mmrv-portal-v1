import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { KeyRound, RefreshCw } from 'lucide-react'
import Owner from './Owner'
import Garage from './Garage'
import { forget, loadGarage, openGarage } from './api'
import './app.css'
import './brand.css'

function App() {
  const [card, setCard] = useState()
  const [warning, setWarning] = useState('')
  const [closed, setClosed] = useState(false)
  function close() {
    forget()
    setCard(null)
    setClosed(true)
    setWarning('')
  }
  useEffect(() => {
    let active = true,
      timer
    async function refresh(open = false) {
      if (!active || (!open && document.hidden)) return
      try {
        const data = await (open ? openGarage() : loadGarage())
        if (!active) return
        setCard(data)
        setWarning('')
        if (open && data) {
          timer = setInterval(() => refresh(), 90000)
          document.addEventListener('visibilitychange', visible)
        }
      } catch (e) {
        if (!active) return
        if (open || e.revoked) setCard(null)
        if (e.revoked) setClosed(true)
        setWarning(
          e.revoked
            ? e.message
            : open
              ? 'Could not open the garage. Check your connection and try again.'
              : 'Could not refresh. You’re seeing the last update.'
        )
      }
    }
    function visible() {
      if (!document.hidden) refresh()
    }
    if (!closed) refresh(true)
    const rescan = () => {
      if (location.hash.includes('key=')) location.reload()
    }
    window.addEventListener('hashchange', rescan)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('hashchange', rescan)
    }
  }, [closed])
  if (card) return <Garage card={card} warning={warning} exit={close} />
  return (
    <main className="gate">
      <img src="/shop.svg" alt="Mitch’s Mobile RV Repair" />
      <KeyRound size={30} />
      <h1>{card === undefined ? 'Opening your garage…' : closed ? 'Garage closed' : 'Your private RV garage'}</h1>
      {card !== undefined && (
        <p>{warning || 'Scan the QR sticker inside your RV or open the private link from the shop.'}</p>
      )}
      {warning && !closed && (
        <button className="btn primary" onClick={() => location.reload()}>
          <RefreshCw size={17} />
          Try again
        </button>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')).render(location.pathname === '/owner' ? <Owner /> : <App />)
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(() => console.warn('Offline shell unavailable'))
