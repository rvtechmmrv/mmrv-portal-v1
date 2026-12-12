# Deploy the Garage Worker

This checklist deploys the production garage. For an isolated phone review, use the [standalone preview](../README.md#review-the-design-on-a-phone).

Use the existing Cloudflare account, a current Node 24 LTS (24.22 or later) and the pinned `cf` CLI. Run from the repository root. If Chromium is missing, run `npx playwright install chromium` after installing dependencies.

```sh
npm ci
npm run check
npx cf auth login
```

1. Confirm the account and hostname before changing DNS. Reuse the **private** `mmrv-media` Standard bucket if present. Check that public URLs, custom domains and permissive object access policies are off. Use a dedicated D1 database and apply all five migrations through `0005_quoteiq.sql`. Run each create command only for a missing resource.

   ```sh
   npx cf d1 create --name mmrv-garage
   npx cf r2 buckets create --name mmrv-media --storage-class Standard
   export MMRV_D1_ID='<database UUID>'
   export MMRV_HOSTNAME='<approved hostname without scheme or path>'
   npx cf d1 migrations apply "$MMRV_D1_ID" --dir migrations
   ```

2. In [Zero Trust Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/), create **one self-hosted application** for the hostname with destinations `/owner`, `/owner/*`, `/api/owner` and `/api/owner/*`. Allow only Mitch’s identity. Keep the public shell and guest routes outside this application. Confirm no more-specific policy bypasses Access. Bypass CDN caching for APIs. Disable third-party scripts and request URL logging on the portal.
3. Prepare a restricted JSON file **outside the repository** (mode 600) containing these eleven string keys. Use the same file for each release.

   | Keys | Values |
   | --- | --- |
   | `GARAGE_KEY`, `FEED_TOKEN` | Two independent secrets. Run `node -p "crypto.randomBytes(32).toString('base64url')"` twice. Back up the signing key securely. Keep the optional Shop App feed token private even when the feed is unused. |
   | `ACCESS_TEAM`, `ACCESS_AUD`, `OWNER_EMAIL` | Issuer origin such as `https://team.cloudflareaccess.com`, application audience tag, exact permitted email. |
   | `PORTAL_ORIGIN` | `https://` plus the configured hostname, no trailing slash. |
   | `QUOTEIQ_MCP_URL`, `QUOTEIQ_TOKEN` | [QuoteIQ read pipeline](quoteiq.md) HTTPS endpoint and dedicated read-only bearer token. The Worker cannot use a ChatGPT connector session. |
   | `QUEUE_TOKEN`, `QUEUE_CLIENT_ID`, `QUEUE_CLIENT_SECRET` | Dedicated [Records credentials](queue.md). |

4. Build and verify in the same shell. Review the D1 UUID and hostname in `.cloudflare/output/v1/workers/default/worker.config.json`. Only `dist/public` goes into static assets. The Worker executes first on every path. The normal dry run never uploads a version.

   ```sh
   export SECRET_FILE='/private/path/garage.json'
   npm run check:deploy
   npx cf deploy --prebuilt --dry-run --no-provision --secrets-file "$SECRET_FILE"
   ```

5. Before cutover, verify [QuoteIQ reads](quoteiq.md) and [queue receipts](queue.md) in staging. Review service names and enrollment flags. At cutover, retire old Pages hosting and any conflicting DNS record on the approved hostname. Reissue any exposed guest links, including old public QuoteIQ links. Then run the live command below. Keep both exported build settings on future releases. Without a hostname, builds specify no domain. Workers.dev and preview URLs are disabled.

   ```sh
   npx cf deploy --prebuilt --no-provision --secrets-file "$SECRET_FILE"
   ```

6. Verify Access challenges both owner paths in a private browser. Verify the guest shell shows no rig without a key. Use an authorized test rig to check rotation and a two-minute private download. From **QuoteIQ** in Truck mode, link that rig to its verified customer and service address. Check its first sync, billing links and service history. Confirm the one-minute cron runs both the QuoteIQ reader and queue retry loop. Review pending requests in Truck mode. Keep demo records local.

For one lost sticker, rotate only that rig in owner mode. A master signing key change invalidates existing links and requires rotating **every** rig, reprinting stickers and refreshing offline devices. A Worker rollback does not restore D1 data or R2 objects.

## Keep extra spend at zero

Review total account use before launch and set usage alerts with headroom. Free allowances are shared. The app uses no paid add-on. R2 can bill overages, and alerts do not cap spending.

- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) includes 100,000 requests daily and 10 ms CPU per request or cron invocation. Count static requests too. Verify CPU for full-size uploads and owner sync under real load.
- [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) includes 5 million rows read and 100,000 written daily, 5 GB total and [500 MB per database](https://developers.cloudflare.com/d1/platform/limits/).
- [R2 Standard](https://developers.cloudflare.com/r2/pricing/) includes 10 GB-month, 1 million Class A and 10 million Class B operations monthly. Check retained plates, request photos and reports. Pause uploads before the shared budget runs out.
- [Observability Free](https://developers.cloudflare.com/observability/pricing/) includes 0.5 GB/day of ingestion. The config disables invocation logs, redacts query strings and samples 1% of traces. Never log credentials, links or request bodies.

### Upload guard

Migration 0003 limits this garage to 8,000,000,000 reserved bytes and 250,000 object writes per UTC month. The byte limit covers the lifetime of the installation. Before enabling uploads, set both limits below the unused Standard allowance in the account. Lower them if the bucket or account already holds data. An example for a smaller allocation follows.

```sql
UPDATE media_budget SET byte_limit = 4000000000, write_limit = 100000 WHERE id = 1;
SELECT * FROM media_budget;
```

D1 reserves bytes and operations atomically before R2 writes. Replacements, failed attempts and deleted uploads continue to count. Reconcile actual bucket usage before adjusting counters. At the limit the Worker refuses new files with HTTP 507. Text requests, QR access and existing downloads continue. This guard cannot cap other workloads or guarantee account-wide charges.

Monitor QuoteIQ reads and account quotas as the number of linked rigs increases. The reader handles one due rig per minute. Check the owner screen’s last sync time before relying on an estimate or balance.
