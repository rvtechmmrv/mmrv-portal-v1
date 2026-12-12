-- A seasonal reminder was never proof of a paid plan. Only reset profiles
-- with the legacy shape. Preserve existing MMRV or VAR enrollment.
UPDATE rigs
SET profile=json_set(profile,'$.membership',json('{"enabled":false,"var":false}'))
WHERE json_type(profile,'$.membership.var') IS NULL
  AND (json_type(profile,'$.membership.due') IS NOT NULL
       OR json_type(profile,'$.membership.perks') IS NOT NULL);

-- One verified QuoteIQ customer and service address can identify only one rig.
CREATE TABLE quoteiq_links (
  rig_id TEXT PRIMARY KEY NOT NULL REFERENCES rigs(id),
  customer_id TEXT NOT NULL,
  address_id TEXT NOT NULL,
  write_key TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  next_attempt INTEGER NOT NULL,
  source_profile TEXT NOT NULL CHECK(json_valid(source_profile)),
  history_json TEXT NOT NULL CHECK(json_valid(history_json)),
  UNIQUE (customer_id,address_id)
);
CREATE INDEX quoteiq_due ON quoteiq_links(next_attempt);

-- Unlinked rigs retain their earlier entries. Linked rigs show only the last
-- complete QuoteIQ snapshot. No historical data needs to be destroyed.
CREATE VIEW garage_history AS
  SELECT id,rig_id,title,date,summary FROM history AS h
  WHERE NOT EXISTS (SELECT 1 FROM quoteiq_links AS q WHERE q.rig_id=h.rig_id)
  UNION ALL
  SELECT json_extract(j.value,'$.id'),q.rig_id,json_extract(j.value,'$.title'),
         json_extract(j.value,'$.date'),json_extract(j.value,'$.summary')
  FROM quoteiq_links AS q, json_each(q.history_json) AS j;

-- An expired event cannot leave a dangling guest-readable file grant.
CREATE VIEW garage_media AS
  SELECT m.id,m.rig_id,m.purpose,m.parent,m.title,m.kind,m.date FROM media AS m
  WHERE m.active=1 AND (m.purpose='plate' OR (m.purpose='document' AND EXISTS (
    SELECT 1 FROM garage_history AS h WHERE h.rig_id=m.rig_id AND h.id=m.parent
  )));
