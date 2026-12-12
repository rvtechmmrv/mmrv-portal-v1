-- No plaintext bearer links. Changing the nonce also invalidates outstanding media grants.
CREATE TABLE rigs (
  id TEXT PRIMARY KEY NOT NULL,
  nonce TEXT NOT NULL,
  guest_hash TEXT NOT NULL UNIQUE,
  profile TEXT NOT NULL CHECK(json_valid(profile))
);
-- Kept outside all portal reads. A shop record can never become a profile field.
CREATE TABLE shop_private (
  rig_id TEXT PRIMARY KEY NOT NULL REFERENCES rigs(id),
  internal_notes TEXT,
  internal_cost_cents INTEGER
);
CREATE TABLE work_cache (
  rig_id TEXT PRIMARY KEY NOT NULL REFERENCES rigs(id),
  revision INTEGER NOT NULL,
  as_of TEXT NOT NULL,
  jobs TEXT NOT NULL CHECK(json_valid(jobs)),
  billing TEXT NOT NULL CHECK(json_valid(billing))
);
CREATE TABLE history (
  id TEXT PRIMARY KEY NOT NULL,
  rig_id TEXT NOT NULL REFERENCES rigs(id),
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  summary TEXT NOT NULL
);
CREATE INDEX history_rig ON history(rig_id, date DESC);
CREATE TABLE media (
  id TEXT PRIMARY KEY NOT NULL,
  rig_id TEXT NOT NULL REFERENCES rigs(id),
  purpose TEXT NOT NULL CHECK(purpose IN ('plate','document','request')),
  parent TEXT NOT NULL,
  content_type TEXT NOT NULL,
  title TEXT,
  kind TEXT,
  date TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX current_plate ON media(rig_id,parent) WHERE purpose='plate' AND active=1;
CREATE INDEX media_rig ON media(rig_id,purpose,active);
