PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 display_name TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS businesses (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
 theme TEXT NOT NULL DEFAULT 'forest' CHECK(theme IN ('forest','terracotta','sage'))
);
CREATE TABLE IF NOT EXISTS business_memberships (
 user_id TEXT NOT NULL REFERENCES users(id), business_id TEXT NOT NULL REFERENCES businesses(id),
 role TEXT NOT NULL CHECK(role IN ('owner','admin','staff')), PRIMARY KEY(user_id,business_id)
);
CREATE TABLE IF NOT EXISTS cards (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), business_id TEXT NOT NULL REFERENCES businesses(id),
 card_number TEXT NOT NULL UNIQUE, credential_hash TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked')),
 UNIQUE(user_id,business_id), UNIQUE(id,business_id)
);
CREATE TABLE IF NOT EXISTS programs (
 id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL,
 target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 100), minimum_minor INTEGER NOT NULL CHECK(minimum_minor >= 0),
 reward TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 UNIQUE(id,business_id)
);
CREATE TABLE IF NOT EXISTS purchases (
 id TEXT PRIMARY KEY, business_id TEXT NOT NULL, card_id TEXT NOT NULL, program_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES users(id), amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
 idempotency_key TEXT NOT NULL, points_recorded INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(business_id,idempotency_key), FOREIGN KEY(card_id,business_id) REFERENCES cards(id,business_id),
 FOREIGN KEY(program_id,business_id) REFERENCES programs(id,business_id)
);
CREATE TABLE IF NOT EXISTS progress (
 card_id TEXT NOT NULL, program_id TEXT NOT NULL, business_id TEXT NOT NULL, stamps INTEGER NOT NULL DEFAULT 0 CHECK(stamps >= 0),
 PRIMARY KEY(card_id,program_id), FOREIGN KEY(card_id,business_id) REFERENCES cards(id,business_id),
 FOREIGN KEY(program_id,business_id) REFERENCES programs(id,business_id)
);
CREATE TABLE IF NOT EXISTS rewards (
 id TEXT PRIMARY KEY, card_id TEXT NOT NULL, program_id TEXT NOT NULL, business_id TEXT NOT NULL,
 purchase_id TEXT NOT NULL UNIQUE REFERENCES purchases(id), description TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','redeemed')),
 redeemed_by TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, redeemed_at TEXT,
 FOREIGN KEY(card_id,business_id) REFERENCES cards(id,business_id), FOREIGN KEY(program_id,business_id) REFERENCES programs(id,business_id),
 CHECK((status='available' AND redeemed_by IS NULL AND redeemed_at IS NULL) OR (status='redeemed' AND redeemed_by IS NOT NULL AND redeemed_at IS NOT NULL))
);
