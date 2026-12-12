-- Existing outbox rows retain their original payload and idempotency key.
ALTER TABLE requests ADD COLUMN services TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(services));
ALTER TABLE requests ADD COLUMN scopes TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(scopes));
