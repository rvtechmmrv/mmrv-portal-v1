# June’s Tier 1 queue

For each submission the Worker delivers a single-row JSON payload via `POST` to `https://mmrv-records.mmrv-ops-relay.workers.dev/v1/queue`. It creates one open Comm row. It sends no guest messages and books no appointment.

## Before enabling live requests

1. Have the Records operator provision a dedicated `garage` identity with only the `write:records` scope. Records currently has no garage preset in `worker/access.ts`. Its operator can add `garage: ["write:records"]` to `initialScopes` before issuing the key through the Records key tool. The default June key lacks this permission. Keep personal and administrator credentials out of the Worker.
2. Allow a dedicated Cloudflare Access service token on the Records queue path. Store its client ID and secret as Worker secrets `QUEUE_CLIENT_ID` and `QUEUE_CLIENT_SECRET`. Store the separate 43-character Records bearer key as `QUEUE_TOKEN`. Keep all three out of source, browser assets and logs.
3. Check that the configured HTTPS owner origin opens the protected `/owner?request=<uuid>` view on an authorized device. The request ID grants no access. Outside the owner session, verify that the link requires Cloudflare Access. Anyone without owner privileges can review only the summary on the private board if they have board access.
4. In a staging environment with a simulated Records receiver, submit a sample service request twice using the same request ID. Verify one applied row under June, the protected reference and zero outgoing messages. The automated adapter tests use injected responses and never contact Records.

## Service names to check

The Worker maps approved service IDs and the rig’s selected equipment through [the catalog](../src/catalog.js). One request can combine **Maintenance & Checkups** with **Repairs & Installs**. Each QuoteIQ name appears once. Multiple appliances share `General Repair` and keep their equipment labels. Installation selections use their own names.

Two requested names lacked exact matches in the 154-service QuoteIQ catalog checked during development. June’s queue retains `Spring Bloom` and `Lap Sealant Service` as supplied. Confirm their current catalog names with the shop before live use. The garage makes no changes to the QuoteIQ catalog.

`Water Heater Drain & Inspect` uses `Water Heater Flush` with a separate requested scope. Check that scope before quoting. Drain and inspect is $125 regular or $100 Member. The full flush is $175.

## What goes on the board

Both the envelope and the single line carry `lane: "june"`. Records uses `fields.Owner: "June"` to assign the `add-row` on `Comm board`. The row holds a short title, guest first name, rig, mapped service names, requested scope where applicable, equipment, photo count, note indicator, next action and owner reference. The full guest note and photos stay in the private garage because Records commits rows to Git history. The Worker sends no magic link, photo URL, payment link or private shop note.

## Retries and reconciliation

Success requires HTTP 200 and exactly one result with `line: 1`, `status: "applied"` and an ID such as `C-0042`. A refusal can also return HTTP 200. A timeout can occur after a successful commit. Keep the original JSON, request UUID as `Idempotency-Key` and Records identity unchanged. A different body with the same key conflicts.

The Worker attempts delivery immediately. Its one-minute cron retries up to eight due requests, with ten minutes between attempts per row. After six days a pending request moves to `review` for manual reconciliation.

Records normally keeps receipts for seven days. Before reissuing any uncertain older request, search the board for its full UUID in `Ref`. If present, reconcile that row. Never rotate the request ID to force a retry.

The adapter follows the Records [queue handler](https://github.com/rvtechmmrv/mmrv-records/blob/e1fc14a/worker/routes.ts#L196-L281), [Comm schema](https://github.com/rvtechmmrv/mmrv-records/blob/e1fc14a/schema/comm.json), [identity scopes](https://github.com/rvtechmmrv/mmrv-records/blob/e1fc14a/worker/access.ts) and [receipt store](https://github.com/rvtechmmrv/mmrv-records/blob/e1fc14a/worker/store.ts). Run `node --test tests/queue.test.js` from the portal directory.
