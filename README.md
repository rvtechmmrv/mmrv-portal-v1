# MMRV Guest Portal & RV Garage 2.0

A Cloudflare Worker serves the mobile garage and a separate Access-protected truck view. D1 stores rigs, work history, cache snapshots and request receipts. Private R2 stores plates, reports and request photos. A scheduled reader imports completed work, open estimates and invoices, active jobs and available profile fields from QuoteIQ. Guests approve and pay through QuoteIQ.

## Try the sample garages

Use Node 24.22 or newer in the 24 LTS line. The demo resets on restart. Use fictional data only. Its separate local entry grants owner access, simulates queue delivery and never opens a payment page.

```sh
npm ci
npm run dev
```

Open [Casey’s garage](http://localhost:3000/) or [Truck mode](http://localhost:3000/owner). Use the guest menu to switch to Truck mode. Search for Jordan to see a different RV with an estimate and no plan. Use localhost or HTTPS for the service worker, clipboard and encrypted storage.

## Review the design on a phone

Run `npm run build:preview` to create `dist/review-worker.js`. Deploy only this standalone module to a separate review Worker with no bindings, secrets or cron. It contains no customers or sample garages. Try Regular, Member and VAR rates and combine selections from both service tabs. The request ends with a local summary. The preview cannot read a garage, send a text or write to June’s queue. Use the local demo for the full guest and truck flows.

## Launch checklist

1. Follow [Cloudflare setup and cutover](docs/deploy.md). Create the D1 database, apply all five migrations, confirm the R2 bucket is private and set the media budget. Configure Access for both the owner page and API.
2. Connect [QuoteIQ’s read pipeline](docs/quoteiq.md) and [June’s Tier 1 queue](docs/queue.md) with separate credentials. Reconcile the two missing service names listed in the queue guide. The [optional Shop App cache](docs/cache.md) can supply active work and balances for unlinked garages only.
3. Verify enrollment before enabling Member or VAR rates. Retire the v1 Pages site and replace its publicly exposed payment and approval links. Never reuse a v1 code as a key. The repository history and old deployments require separate cleanup.
4. Run the checks below and verify an authorized test rig on the final hostname before handing out stickers.

## Mitch’s truck checklist

- **At the shop**, open `/owner` through Cloudflare Access on a private, locked device. Add the rig, appliances and warranty dates. Check **MMRV Member Plan** ($119/yr) or **VAR** ($39/yr) only for enrolled guests. VAR sets labor to $127.50/hr with no free trip bank. The Member toggle controls discounted maintenance rates.
- **Connect QuoteIQ.** Verify the customer, VIN and service address. Choose **QuoteIQ** on the rig and enter the contact ID and service address place ID. Leave it unlinked if more than one RV shares the pair. Check the last sync, completed work and billing against QuoteIQ before sharing.
- **Review guest files.** Use **Attach PDF** on an imported service entry. Check each plate photo and PDF for the correct rig. Keep private notes and costs out of all shared fields and files.
- **Print or share.** Choose **QR sticker**. Check the guest and VIN. Print at actual size, 3.5 × 2 inches, with browser headers and footers off. Scan the result on a different phone. Stick it inside a cabinet or bay. Anyone who can copy it can open that RV. Replace the link after a loss or accidental disclosure, reprint and refresh all truck devices. For an ownership change, revoke the old sticker with **Replace link and QR code** and create a separate garage for the new owner. Keep prior history, documents and billing private.
- **Before leaving coverage** install the owner PWA from `/owner`. In that installed app choose **Set up offline** and use a unique passphrase of at least 12 characters. On later trips unlock the vault, sync, then use **Save plates offline** on each rig you need. Test a reload in airplane mode. Existing PDFs and guest requests require signal.
- **At the RV** unlock the saved cards, search by guest, rig, VIN, appliance model or serial, then view saved plates, print a sticker or add a plate photo. Offline photos stay encrypted until the app syncs. Verify the pending count clears after reconnecting. Keep the device unlocked and the app open during sync.
- **End of day** check pending requests and follow up on any marked `review`. Lock the vault. The 15-minute idle lock hides the cards but does not end an Access login. Sign out of Access separately. Removing offline data, clearing the browser or losing the passphrase can lose unsynced photos.

## Verification

```sh
npx playwright install chromium  # only if Chromium is absent
npm run check
npm run check:deploy
```

The first check exercises the actual Worker in Miniflare with disposable D1 and R2, isolated Access signing keys and a local Records substitute. Chromium checks phone and desktop layouts, private downloads, mixed service requests, member pricing, request attachments, QR decoding in print layout, offline lookup and photo sync. The second builds Cloudflare output and performs a deployment dry run. Neither check publishes or uses live credentials.

## Data boundaries

- Each private link carries a 256-bit HMAC in the URL fragment. The client removes it from the address bar, retains it in tab session storage and uses a bearer header. **Close garage** clears the session key. An indexed digest binds requests to one rig. Replacing the nonce invalidates the link. No guest endpoint accepts a rig ID to select a garage.
- The Worker projects explicit fields on read. Private notes and costs stay in a separate table, outside all portal queries. Guest file grants last 120 seconds, bind to the current link and require the same bearer on retrieval. Request attachments stay owner-only. There are no public R2 URLs.
- Online owner access requires a signed, unexpired Access JWT with the configured issuer, audience and owner email. Only the application shell is cached by the service worker. The opt-in IndexedDB vault encrypts card snapshots, selected plates and unsent photos with AES-GCM and PBKDF2-SHA256. An offline device cannot see a revocation until reconnecting. Treat the device and its passphrase as sensitive.
- Guests read the D1 snapshot on entry, when their tab becomes visible and every 90 seconds while visible. Guest requests never wake a bot or trigger a QuoteIQ refresh. The scheduled reader refreshes one due rig per minute, with at least five minutes between pulls for each rig. Failed syncs preserve the last complete snapshot. The service form permits up to three JPEG, PNG or WebP photos of 5 MiB each. Reports can be up to 8 MiB. Warranty alerts turn amber within 90 days and red after expiration, by Chicago date.
- The server keeps a durable request outbox and reuses the same key for delivery retries. Requests are limited to five per rig per hour. Only an applied Records receipt marks a row sent. No automatic replies or bookings run here.

Both headers show the unmodified long logo from `logo-main-v3.svg` on white so the wrench stays visible. The golden-hour RV scene is an AI-generated WebP. The app ships all browser assets locally. The production build excludes the legacy portal, customer files, test fixtures and development sign-in.
