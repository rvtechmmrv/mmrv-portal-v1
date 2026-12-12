import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import jsQR from 'jsqr'
import { PNG } from 'pngjs'
import { garages } from '../fixtures/sample.js'

export async function checkTruck(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })
  const page = await context.newPage()
  const dialog = page.getByRole('dialog')
  const click = (name, within = page) => within.getByRole('button', { name, exact: true }).click()
  const [first, second] = garages
  const passphrase = 'only for the local test'
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.goto(origin + '/owner')
    await page.getByText(first.vin).waitFor()
    assert.equal(
      await page.locator('.t-brand').evaluate((e) => getComputedStyle(e).backgroundColor),
      'rgb(255, 255, 255)'
    )
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    assert.equal(await page.getByRole('button', { name: 'Add entry' }).count(), 0)
    await page.getByRole('heading', { name: 'Service history' }).waitFor()
    assert.equal(
      await page.getByRole('link', { name: '(903) 865-3518' }).first().getAttribute('href'),
      'tel:+19038653518'
    )
    assert.equal(
      new URL(await page.getByRole('link', { name: 'www.mmrvrepairs.com' }).first().getAttribute('href')).hostname,
      'www.mmrvrepairs.com'
    )
    await click('QuoteIQ')
    await dialog.getByLabel('Customer ID').waitFor()
    await dialog.getByLabel('Service address ID').waitFor()
    await dialog.getByText(first.vin, { exact: true }).waitFor()
    await click('Close', dialog)
    await click('QR sticker')
    const expected = await dialog.getByLabel('Guest link').inputValue()
    await page.emulateMedia({ media: 'print' })
    const sticker = dialog.locator('.t-sticker')
    const bounds = await sticker.boundingBox()
    assert.ok(Math.abs(bounds.width - 3.5 * 96) < 1 && Math.abs(bounds.height - 2 * 96) < 1)
    assert.equal(await dialog.getByText('Copy link').isVisible(), false)
    const png = PNG.sync.read(await sticker.screenshot())
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
    assert.ok(decoded, 'Could not decode the sticker in print layout')
    assert.equal(decoded.data, expected)
    assert.equal(new URL(decoded.data).origin, origin)
    const pdf = await page.pdf({ format: 'Letter' })
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
    await page.emulateMedia({ media: 'screen' })
    await page.keyboard.press('Escape')

    // Scan in a separate browser profile with no owner session or saved token.
    const guest = await browser.newPage()
    try {
      const [response] = await Promise.all([
        guest.waitForResponse((r) => r.url() === origin + '/api/garage'),
        guest.goto(decoded.data),
      ])
      const view = await response.json()
      assert.equal(view.vin, first.vin)
      assert.equal(view.model, first.model)
      assert.equal(view.magicLink, undefined)
      assert.equal(view.quoteiq, undefined)
      await click('Rig details', guest)
      await guest.getByRole('dialog').getByText(first.vin, { exact: true }).waitFor()
    } finally {
      await guest.close()
    }

    await click('Set up offline')
    await dialog.getByLabel('Vault passphrase').fill(passphrase)
    await dialog.getByLabel('Repeat passphrase').fill(passphrase)
    await click('Save for offline use')
    await page.getByText(/Garage cards saved/).waitFor()
    const downloads = []
    page.on('request', (req) => {
      if (req.url().startsWith(origin + '/api/owner/media/')) downloads.push(req.url().split('/').at(-1))
    })
    await click('Save plates offline')
    await page.getByText('Plates saved offline', { exact: true }).waitFor()
    assert.deepEqual(downloads, first.equipment.map((item) => item.photoId).filter(Boolean))
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    await click('Lock')
    await context.setOffline(true)
    await page.reload()
    await click('Unlock vault')
    await dialog.getByLabel('Vault passphrase').fill('an incorrect phrase')
    await click('Unlock vault', dialog)
    await dialog.getByRole('alert').waitFor()
    assert.equal(await page.getByText(first.vin).count(), 0)
    await dialog.getByLabel('Vault passphrase').fill(passphrase)
    await click('Unlock vault', dialog)
    const search = page.getByLabel('Search rigs')
    await search.fill(second.equipment[0].serial)
    await page.getByText(second.vin).waitFor({ timeout: 1000 })
    assert.equal(await page.getByRole('button', { name: 'View plate' }).count(), 0)
    await search.fill(first.customer)
    await page.getByText(first.vin).waitFor({ timeout: 1000 })
    assert.equal(await page.getByRole('button', { name: 'QuoteIQ' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Attach PDF' }).count(), 0)
    const ac = page.getByRole('article').filter({ hasText: 'Air conditioner' })
    await click('View plate', ac)
    const saved = dialog.getByRole('img', { name: 'Air conditioner data plate' })
    await saved.evaluate((img) => img.decode())
    assert.match(await saved.getAttribute('src'), /^blob:/)
    await click('Close')
    await click('Add plate photo for Air conditioner')
    const photo = 'fixtures/plate-rear.jpg'
    await dialog.locator('input[type=file]').setInputFiles(photo)
    await click('Save photo')
    await page.getByText(/Waiting to sync: 1 photo/).waitFor()

    // Reopen with no signal to verify both the encrypted card and pending
    // picture survive closing the app. The password must be supplied again.
    await page.reload()
    await click('Unlock vault')
    await dialog.getByLabel('Vault passphrase').fill(passphrase)
    await click('Unlock vault', dialog)
    await page.getByText(/Waiting to sync: 1 photo/).waitFor()
    await page.getByRole('button', { name: 'Sync', exact: true }).waitFor()
    const [sync] = await Promise.all([
      page.waitForResponse((r) => r.url() === origin + '/api/owner/plate'),
      context.setOffline(false),
    ])
    assert.equal(sync.status(), 200)
    const rig = await sync.json()
    const plate = rig.equipment.find((e) => e.id === first.equipment[0].id).photoId
    assert.notEqual(plate, first.equipment[0].photoId)
    const object = await context.request.get(origin + '/api/owner/media/' + plate)
    assert.deepEqual(await object.body(), await readFile(photo))
    await page.getByText(/Waiting to sync/).waitFor({ state: 'detached' })
    // Replacing one plate must invalidate the old copy, not show it forever.
    await page.getByRole('button', { name: 'Save plates offline' }).waitFor()

    const entry = first.history.at(-1)
    const work = page.getByRole('article').filter({ hasText: entry.title })
    await click('Attach PDF', work)
    await dialog.getByText(entry.title, { exact: true }).waitFor()
    assert.equal(await dialog.locator('textarea,input:not([type=file])').count(), 0)
    await dialog.locator('input[type=file]').setInputFiles('fixtures/inspection.pdf')
    await dialog.getByLabel('Document type').selectOption('Inspection report')
    await click('Save PDF')
    await work.getByRole('link', { name: /Inspection report/ }).waitFor()
    await click('Edit rig')
    await dialog.getByRole('checkbox', { name: /MMRV Member Plan/ }).uncheck()
    await dialog.getByRole('checkbox', { name: /VAR/ }).check()
    await click('Save rig')
    await dialog.waitFor({ state: 'hidden' })
    const updated = await context.request.get(origin + '/api/garage', {
      headers: { Authorization: 'Bearer ' + new URL(decoded.data).hash.slice(5) },
    })
    const view = await updated.json()
    assert.deepEqual(view.membership, { enabled: false, var: true })
    assert.ok(view.documents.some((d) => d.kind === 'Inspection report' && d.historyId === entry.id))
    assert.deepEqual(view.history, rig.history)
    assert.equal(view.equipment[0].photoId, plate)
    await click('Offline settings')
    page.once('dialog', (d) => d.accept())
    await click('Remove offline data')
    await page.getByRole('button', { name: 'Set up offline' }).waitFor()
    const remaining = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('mmrv-truck')
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const count = db.transaction('vault').objectStore('vault').count()
            count.onsuccess = () => {
              db.close()
              resolve(count.result)
            }
            count.onerror = () => reject(count.error)
          }
        })
    )
    assert.equal(remaining, 0, 'Wiping the vault must remove saved plates too')
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}
