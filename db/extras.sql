CREATE TABLE IF NOT EXISTS customer_profiles (
 user_id TEXT PRIMARY KEY REFERENCES users(id), birthday TEXT, phone TEXT,
 email_marketing INTEGER NOT NULL DEFAULT 0 CHECK(email_marketing IN (0,1)),
 whatsapp_marketing INTEGER NOT NULL DEFAULT 0 CHECK(whatsapp_marketing IN (0,1))
);
CREATE TABLE IF NOT EXISTS extra_benefits (
 id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('stamps','points','weekday','month','birthday')),
 reward TEXT NOT NULL, target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 100000),
 minimum_minor INTEGER NOT NULL DEFAULT 0 CHECK(minimum_minor >= 0),
 points_step_minor INTEGER NOT NULL DEFAULT 100 CHECK(points_step_minor > 0),
 weekday INTEGER CHECK(weekday BETWEEN 0 AND 6), month INTEGER CHECK(month BETWEEN 1 AND 12),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(id,business_id)
);
CREATE TABLE IF NOT EXISTS extra_progress (
 card_id TEXT NOT NULL, benefit_id TEXT NOT NULL, business_id TEXT NOT NULL,
 balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0), PRIMARY KEY(card_id,benefit_id),
 FOREIGN KEY(card_id,business_id) REFERENCES cards(id,business_id),
 FOREIGN KEY(benefit_id,business_id) REFERENCES extra_benefits(id,business_id)
);
CREATE TABLE IF NOT EXISTS extra_rewards (
 id TEXT PRIMARY KEY, card_id TEXT NOT NULL, benefit_id TEXT NOT NULL, business_id TEXT NOT NULL,
 purchase_id TEXT NOT NULL REFERENCES purchases(id), description TEXT NOT NULL, period_key TEXT,
 status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','redeemed')),
 redeemed_by TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, redeemed_at TEXT,
 FOREIGN KEY(card_id,business_id) REFERENCES cards(id,business_id),
 FOREIGN KEY(benefit_id,business_id) REFERENCES extra_benefits(id,business_id),
 CHECK((status='available' AND redeemed_by IS NULL AND redeemed_at IS NULL) OR (status='redeemed' AND redeemed_by IS NOT NULL AND redeemed_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS extra_period_once ON extra_rewards(card_id,benefit_id,period_key) WHERE period_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS campaigns (
 id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id), name TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')), subject TEXT NOT NULL, message TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS business_settings (
 business_id TEXT PRIMARY KEY REFERENCES businesses(id), base_program_enabled INTEGER NOT NULL DEFAULT 1 CHECK(base_program_enabled IN (0,1))
);

-- Una fecha mensual acompaña al beneficio sin alterar las reglas históricas.
CREATE TABLE IF NOT EXISTS benefit_month_days (
 benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id) ON DELETE CASCADE,
 day_of_month INTEGER NOT NULL CHECK(day_of_month BETWEEN 1 AND 31)
);
