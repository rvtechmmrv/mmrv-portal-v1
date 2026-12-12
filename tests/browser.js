import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { startLocal, localFeed } from '../scripts/local.js'
import { garages } from '../fixtures/sample.js'
import { checkTruck } from './truck.js'

const reserve = createServer().listen(0, '127.0.0.1')
await once(reserve, 'listening')
const { port } = reserve.address()
await new Promise((resolve) => reserve.close(resolve))
const origin = 'http://localhost:' + port
const server = await startLocal({ port, origin })
const browser = await chromium
  .launch({
    executablePath: process.env.CHROME_BIN || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  })
  .catch(async (error) => {
    await server.dispose()
    throw error
  })

async function checkGuest() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  page.setDefaultTimeout(8000)
  const click = (label) => page.getByRole('button', { name: label, exact: true }).click()
  const modal = page.getByRole('dialog')
  const close = () => page.keyboard.press('Escape')
  await page.goto(origin)
  await page.getByText('Awning motor replacement').waitFor()
  for (const width of [320, 375, 620, 740, 768, 940, 1024, 1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),
      'Overflow at ' + width
    )
  }
  assert.equal(
    await page.locator('.mast .logo').evaluate((e) => getComputedStyle(e).backgroundColor),
    'rgb(255, 255, 255)'
  )
  assert.equal(await page.locator('header a[href^="tel:"]').getAttribute('href'), 'tel:+19038653518')
  assert.equal(await page.locator('footer a[href="https://www.mmrvrepairs.com/"]').count(), 1)
  assert.equal(await page.locator('.hero h1').evaluate((h) => getComputedStyle(h).textTransform), 'uppercase')
  await click('View member pricing')
  const brochure = await modal.innerText()
  for (const expected of [
    '$119',
    '$9.92',
    '$135',
    '$75',
    '4th',
    '$140',
    '$25',
    '$250',
    '$100',
    '$300',
    'Water Heater Drain & Inspect',
  ])
    assert.ok(brochure.includes(expected), expected)
  await close()
  await click('View details')
  await modal.getByText(garages[0].jobs[0].detail).waitFor()
  await close()
  await click('View & pay in QuoteIQ')
  await modal.getByText(/This is a sample/).waitFor()
  await close()
  await click('Equipment')
  await page.getByLabel('Search equipment').fill(garages[0].equipment[0].serial)
  assert.equal(await page.locator('.unit').count(), 1)
  await page.locator('.unit').click()
  await modal.getByText(garages[0].equipment[0].serial).waitFor()
  await modal.locator('img').evaluate((img) => img.decode())
  await modal.getByRole('button', { name: 'Request service' }).click()
  assert.equal(
    await modal.getByRole('button', { name: 'Air conditioner', exact: true }).getAttribute('aria-pressed'),
    'true'
  )
  await modal.locator('textarea').fill('It quits cooling at noon.')
  await modal.locator('input[type=file]').setInputFiles('fixtures/plate-ac.jpg')
  await click('Send request')
  await modal.getByText('Sample request saved').waitFor()
  await click('Done')
  await click('Service history')
  await page.getByText(garages[0].history[1].summary).waitFor()
  assert.equal(await page.locator('.event .download').count(), 2)
  await click('Documents')
  for (const [i, file] of ['inspection', 'solar'].entries()) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.download').nth(i).click()])
    assert.deepEqual(await readFile(await download.path()), await readFile('fixtures/' + file + '.pdf'))
  }
  await click('Overview')
  await click('Request service')
  assert.equal(
    await modal.getByRole('tab', { name: 'Maintenance & Checkups' }).getAttribute('aria-selected'),
    'true'
  )
  await click('Spring Ready Checkup')
  await modal.getByRole('tab', { name: 'Repairs & Installs' }).click()
  await click('Awning Fabric Replacement')
  await click('Send request')
  await modal.getByText('Sample request saved').waitFor()
  await click('Done')
  const { garages: cards } = await (await page.request.get(origin + '/api/owner')).json()
  const [seasonal, repair] = cards.find((r) => r.id === 'rig-imagine').requests
  assert.deepEqual(seasonal.services, ['Spring Bloom', 'Awning Replacement (Fabric Only)'])
  assert.deepEqual(repair.services, ['General Repair'])
  assert.deepEqual(repair.equipmentIds, ['ac-front'])
  assert.equal(repair.photoIds.length, 1)
  assert.equal(repair.note, 'It quits cooling at noon.')
  const invoice = { ...garages[0].billing[0], url: 'https://quoteiq-2.web.app/invoices/TestOnly' }
  const push = await page.request.post(origin + '/api/cache', {
    headers: { Authorization: 'Bearer ' + localFeed },
    data: {
      rigId: 'rig-imagine',
      revision: 2,
      asOf: new Date().toISOString(),
      jobs: [{ ...garages[0].jobs[0], stage: 'In Progress' }],
      billing: [invoice],
    },
  })
  assert.equal(push.status(), 200)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const pay = page.getByRole('link', { name: 'View & pay in QuoteIQ' })
  assert.equal(await pay.getAttribute('href'), invoice.url)
  assert.equal(await pay.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(await page.locator('li[aria-current=step]').textContent(), 'In Progress')
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const cached = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((req) => new URL(req.url).pathname)
        )
      )
    ).flat()
  )
  assert.ok(cached.includes('/index.html') && !cached.some((path) => path.startsWith('/api/')))
  await click('Guest menu')
  await click('Close garage')
  await page.getByText('Garage closed').waitFor()
  assert.deepEqual(errors, [])
  await page.close()
}
try {
  await checkGuest()
  console.log(
    'PASS • Guest layouts, live status, invoice destination, plate, requests, downloads and private cache boundary'
  )
  await checkTruck(browser, origin)
  console.log('PASS • QR, offline lock, search, queued plate sync, QuoteIQ, report attachment, membership and wipe')
} finally {
  await browser.close()
  await server.dispose()
}
