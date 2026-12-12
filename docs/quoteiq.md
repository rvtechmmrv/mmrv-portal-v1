# Read QuoteIQ into the garage

[The Worker adapter](../src/quoteiq.js) reads one explicitly linked garage at a time. Guest browser requests read the sanitized D1 snapshot. They never contact QuoteIQ or invoke a bot. No QuoteIQ send, scheduling, invoice creation, payment or update tools are used.

## Connect the read pipeline

1. Use an operator-approved QuoteIQ Streamable HTTP MCP endpoint and a dedicated read-only credential. Set the Worker secrets `QUOTEIQ_MCP_URL` to its exact HTTPS endpoint and `QUOTEIQ_TOKEN` to its bearer token. A ChatGPT connector login does not supply credentials to a deployed Worker. Keep these values out of the repository, browser, preview, QR links and logs. If the provider uses expiring access tokens, its operator needs to maintain the credential.
2. Permit only `customers_list`, `schedules_list`, `invoices_list` and `estimates_list`. The Worker initializes a session and accepts JSON or server-sent events, checks each QuoteIQ action receipt and follows cursors. The endpoint must support exact customer filters and `includeRaw`. Redirection, truncation without a valid cursor, contradictory customer or document IDs, or a missing address mapping abort the refresh. The Worker excludes individual jobs, invoices and estimates with an unverified service address. When both `address_id` and `customer_address_id` are present, both must match.
3. Confirm a single RV for each mapped pair. Use the exact contact document ID for `customerId` and its verified service address’s `customer_addresses_list[].place_id` for `addressId`. Confirm the guest and VIN in the shop before enabling the link. The address identifies a place, so two RVs for one customer at that same place cannot safely be distinguished. Leave ambiguous pairs unlinked. Never match on name, unstructured notes or address text.
4. After migration `0005_quoteiq.sql`, use the Access-protected owner screen to link the rig. Its `POST /api/owner/quoteiq` accepts exactly `{id, customerId, addressId}`. Every pull must match the saved guest name, ignoring case and spacing, even if the VIN matches. VINs must agree when present on both sides. Verify any missing VIN manually. A rig and a customer/address pair can each be linked once.
5. Use a controlled staging account to check a completed schedule, a standalone paid invoice, an active job and an open estimate. Confirm the direct QuoteIQ guest links before sharing a sticker. Inspect the guest JSON for private fields and cross-rig records. Use `node --test tests/quoteiq.test.js tests/sync.test.js` for the local synthetic tests.

## Existing garages

A saved garage keeps its guest and VIN even before linking. You may fill in a blank VIN once. Create a new garage and sticker for another guest or rig to keep their records separate.

Migration `0005_quoteiq.sql` turns off the former seasonal plan for profiles with `due` or `perks` and no `var` field. It leaves current MMRV and VAR enrollments intact. Check payment and plan eligibility before turning on either badge for a former seasonal customer.

## Refresh and recovery

The first successful pull stores the profile, work, billing and history together. A one-minute cron picks the oldest due link and leases one rig per run. Each rig becomes eligible five minutes after its last pull. Allow one additional minute per rig beyond five, plus time for the source to answer. A failed read, changed VIN, lost lease or concurrent garage edit preserves the last complete data. Check the owner's `quoteiq.syncedAt` and the `quoteiq_sync_failed` Worker log event. Review the upstream record and credential if a link falls behind. The next eligible run retries automatically.

Owner edits retain the fields supplied by the linked source. Membership and equipment stay local. Legacy `/api/cache` pushes cannot change linked garages. Their earlier history and file rows remain stored privately. Only events in the current QuoteIQ snapshot appear. Upload customer-ready PDFs to an existing event using `/api/owner/document` with form fields `id`, `historyId`, `kind` and `document`. If the event disappears from the source, the garage stops serving that PDF even to a guest with a previously signed URL.

## What crosses the boundary

| From the QuoteIQ read tools | Shared in the garage |
| --- | --- |
| Exact contact by `recordId` | First and last name. Standard contact records do not guarantee RV specifications. If the pipeline supplies a structured `rig` or `rv` object on that address, only year, make, model, type, VIN, roof, battery and solar fields are eligible. Preserve verified local fields when absent. |
| Schedules for that customer with matching `customer_address_id` | Pending means Booked. Explicit parts, scheduling and in-progress milestones are mapped when present. Completed visits appear in history. When no job is active, the most recent visit also shows Complete for 48 hours after the visit date. Cancelled and unknown states stay hidden. |
| Invoices and estimates with matching `customer_id` and `address_id` | Paid or completed invoices appear in history. A schedule linked by `schedule_invoice_id` supersedes its paid invoice in history. Open invoices use total less paid amount. Open estimates use the quoted total. Converted or declined estimates stay out. Only the known QuoteIQ invoice or estimate guest path is emitted. |
| Exact catalog `service_name` matches | Fixed public-facing service labels. Unrecognized or custom line items fall back to “RV service.” |

The adapter never forwards raw document titles, service descriptions, customer notes, internal comments, vendor costs, materials, margins, contact channels, addresses, attachments or short URLs. History and job identifiers are stable hashes. Financial cards intentionally include guest document links.

A normal refresh uses six HTTP requests. The adapter permits up to fifteen requests per mapping, ten raw records per list page and 2 MiB per RPC response. It refuses a snapshot with more than twelve active jobs or twelve open documents. Monitor the last successful sync and resolve a stopped refresh before relying on its balance. For an existing trusted process that already reads these same tools, `projectQuoteIQ(mapping, rows)` accepts those four arrays keyed by tool name and performs the identical field projection in memory.
