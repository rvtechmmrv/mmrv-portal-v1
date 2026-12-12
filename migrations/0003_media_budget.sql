-- Dedicated garage quota. Set below the remaining shared account allowances.
-- Count attempted writes conservatively, including replaced photos and failed uploads.
CREATE TABLE media_budget (
  id INTEGER PRIMARY KEY CHECK (id=1),
  bytes_used INTEGER NOT NULL DEFAULT 0 CHECK (bytes_used>=0),
  byte_limit INTEGER NOT NULL DEFAULT 8000000000 CHECK (byte_limit BETWEEN 0 AND 10000000000),
  month TEXT NOT NULL DEFAULT '',
  writes INTEGER NOT NULL DEFAULT 0,
  write_limit INTEGER NOT NULL DEFAULT 250000 CHECK (write_limit BETWEEN 0 AND 1000000)
);
INSERT INTO media_budget(id) VALUES (1);
