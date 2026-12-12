-- This row doubles as the outbox. Retry the same payload with the same key.
CREATE TABLE requests (
  id TEXT PRIMARY KEY NOT NULL,
  rig_id TEXT NOT NULL REFERENCES rigs(id),
  client_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('seasonal','service')),
  note TEXT NOT NULL,
  equipment TEXT NOT NULL,
  photos TEXT NOT NULL,
  created INTEGER NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sent','review')),
  next_attempt INTEGER NOT NULL DEFAULT 0,
  receipt TEXT,
  UNIQUE(rig_id,client_key)
);
CREATE INDEX retry_queue ON requests(state,next_attempt);
CREATE INDEX request_rig ON requests(rig_id,created DESC);
