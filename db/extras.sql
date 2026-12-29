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
-- El límite se controla por transacción; el índice anterior impedía más de un uso por período.
DROP INDEX IF EXISTS extra_period_once;
CREATE INDEX IF NOT EXISTS extra_period_lookup ON extra_rewards(card_id,benefit_id,period_key) WHERE period_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS extra_reward_purchase_once ON extra_rewards(card_id,benefit_id,purchase_id,period_key) WHERE period_key IS NOT NULL;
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

CREATE TABLE IF NOT EXISTS campaign_deliveries (
 campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL CHECK(status IN ('pending','sending','sent','failed','skipped')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(campaign_id,user_id)
);

-- Histórico por compra; se guarda el nombre vigente aunque el programa cambie.
CREATE TABLE IF NOT EXISTS purchase_points (
 purchase_id TEXT NOT NULL REFERENCES purchases(id), business_id TEXT NOT NULL REFERENCES businesses(id),
 benefit_id TEXT NOT NULL, benefit_name TEXT NOT NULL, points INTEGER NOT NULL CHECK(points >= 0),
 PRIMARY KEY(purchase_id,benefit_id),
 FOREIGN KEY(benefit_id,business_id) REFERENCES extra_benefits(id,business_id)
);

-- Por defecto cumpleaños aplica solo el día; opción de mes para nuevos beneficios.
CREATE TABLE IF NOT EXISTS benefit_birthday_periods (
 benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id) ON DELETE CASCADE,
 period TEXT NOT NULL CHECK(period IN ('day','month'))
);

CREATE TABLE IF NOT EXISTS purchase_discounts (
 purchase_id TEXT PRIMARY KEY REFERENCES purchases(id), business_id TEXT NOT NULL REFERENCES businesses(id),
 benefit_id TEXT NOT NULL, benefit_name TEXT NOT NULL, percent INTEGER NOT NULL CHECK(percent BETWEEN 1 AND 99),
 gross_minor INTEGER NOT NULL CHECK(gross_minor>0), discount_minor INTEGER NOT NULL CHECK(discount_minor>=0),
 FOREIGN KEY(benefit_id,business_id) REFERENCES extra_benefits(id,business_id)
);

CREATE TABLE IF NOT EXISTS benefit_usage_limits (
 benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id) ON DELETE CASCADE,
 max_per_day INTEGER NOT NULL CHECK(max_per_day BETWEEN 0 AND 1000)
);

CREATE TABLE IF NOT EXISTS benefit_discount_caps (benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id) ON DELETE CASCADE, cap_minor INTEGER NOT NULL CHECK(cap_minor > 0));

CREATE TABLE IF NOT EXISTS benefit_first_purchase (benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS purchase_discount_rewards (purchase_id TEXT PRIMARY KEY REFERENCES purchases(id), reward_id TEXT NOT NULL REFERENCES extra_rewards(id));

-- Las condiciones adicionales son opcionales y no modifican los beneficios existentes.
CREATE TABLE IF NOT EXISTS benefit_schedule (
 benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id) ON DELETE CASCADE,
 starts_on TEXT, ends_on TEXT, weekdays INTEGER NOT NULL DEFAULT 127 CHECK(weekdays BETWEEN 1 AND 127),
 CHECK(starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on)
);

-- Conserva referencias históricas al eliminar un beneficio de la gestión activa.
CREATE TABLE IF NOT EXISTS benefit_deleted (benefit_id TEXT PRIMARY KEY REFERENCES extra_benefits(id), deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
