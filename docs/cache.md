# Optional Shop App cache for unlinked rigs

Use [the QuoteIQ reader](quoteiq.md) for linked rigs. A successful link replaces both job and billing arrays and begins automatic history and profile updates. The Worker rejects later cache overrides for that rig with `updated: false`. Remove linked rigs from the publisher. This older integration can supply jobs and billing only for unlinked garages.

Run [shop-cache.js](../scripts/shop-cache.js) inside the existing trusted Node publisher after a successful [Desk jobs feed](https://github.com/rvtechmmrv/mmrv-records/blob/e1fc14a/worker/desk-feeds.ts) refresh. Pass the outgoing jobs feed or its cached `jobs` object. The helper reads only the supplied data. Guest traffic never wakes a bot or contacts QuoteIQ.

## Synthetic example

Run this from the project root to preview a snapshot locally. It makes no requests.

```sh
node --input-type=module <<'JS'
import {buildSnapshots} from './scripts/shop-cache.js'
const source = {
  event_id:'demo-42', revision:42, as_of_ct:'2026-12-11T10:30:00-06:00',
  rows:[{
    job_ref:'desk:22', job_date:'2026-12-14', window:null, guest_label:'Sample',
    place_label:'Sample town', services:'Internal scope', state:'scheduled',
    updated_ct:'2026-12-11T10:15:00-06:00'
  }]
}
const rigs = [{
  rigId:'sample-rig',
  jobs:[{job_ref:'desk:22', id:'roof', title:'Roof seal check',
    milestone:'Parts Ordered', dates:['2026-12-10','2026-12-11']}],
  billing:[{id:'inv-1',kind:'Invoice',title:'Roof seal check',amountCents:7500,
    date:'2026-12-11',url:'https://quoteiq-2.web.app/invoices/Sample_1'}]
}]
console.dir(buildSnapshots(source, rigs), {depth:null})
JS
```

## Publishing

1. Keep a private mapping from each stable `job_ref` to the correct garage `rigId`. Supply a guest-safe job ID, title, optional detail and optional dates in stepper order. Use empty strings for unknown step dates. Desk labels, addresses, services and internal job references never enter the guest snapshot.
2. A scheduled job shows **Booked** unless the shop supplies a confirmed **Parts Ordered** or **Ready to Schedule** milestone. On the way and on site show **In Progress**. Done shows **Complete**. Cancelled removes the job. A stale flag, duplicate mapping or missing mapped job stops the batch before sending. Unmapped source jobs are ignored.
3. Check every open QuoteIQ document against its rig. Use integer cents and the correct guest link under `https://quoteiq-2.web.app/invoices/` or `/estimates/`. Remove paid or closed items. Each listed rig replaces **both** arrays. Supply `jobs: []` and `billing: []` to clear both. Omitted rigs keep their last snapshot.
4. Configure the publisher with `PORTAL_ORIGIN` (the exact HTTPS origin without a trailing slash) and the matching private `FEED_TOKEN`. Import `publishShopCache` from the same module and call `await publishShopCache(process.env, source, rigs)` with verified real inputs. Each rig gets one authenticated `POST /api/cache`. Keep tokens, mappings and payloads out of logs.

Advance the source revision for every change, including billing or milestones. A response of `updated: false` means the rig is linked to QuoteIQ or already has the same or a newer revision. After a partial run, retry the same batch unchanged. Run `node --test tests/shop-cache.test.js` to check the adapter without a live account.
