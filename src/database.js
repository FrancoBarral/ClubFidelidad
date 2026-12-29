import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { randomUUID as getRandomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';

export function openDatabase(path = resolve(process.env.CLUB_DATABASE_PATH || 'data/club.sqlite')) {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../db/extras.sql', import.meta.url), 'utf8'));
  db.exec(`CREATE TABLE IF NOT EXISTS business_details (business_id TEXT PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE, address TEXT NOT NULL DEFAULT '', photo BLOB);
  CREATE TABLE IF NOT EXISTS user_photos (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, photo BLOB NOT NULL);`);
  const businessColumns = db.prepare('PRAGMA table_info(business_details)').all().map(c=>c.name);
  if(!businessColumns.includes('category')) db.exec("ALTER TABLE business_details ADD COLUMN category TEXT NOT NULL DEFAULT ''");
  if(!businessColumns.includes('latitude')) db.exec('ALTER TABLE business_details ADD COLUMN latitude REAL');
  if(!businessColumns.includes('longitude')) db.exec('ALTER TABLE business_details ADD COLUMN longitude REAL');
  if(!businessColumns.includes('banner')) db.exec('ALTER TABLE business_details ADD COLUMN banner BLOB');
  if (!db.prepare('PRAGMA table_info(purchases)').all().some(c => c.name === 'points_recorded')) db.exec('ALTER TABLE purchases ADD COLUMN points_recorded INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(campaigns)').all().some(c => c.name === 'template_name')) db.exec("ALTER TABLE campaigns ADD COLUMN template_name TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);`);
  db.exec(`CREATE TABLE IF NOT EXISTS login_attempts (
    address_hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS login_attempts_expiry ON login_attempts(expires_at);`);
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'location_preference')) db.exec('ALTER TABLE users ADD COLUMN location_preference INTEGER DEFAULT NULL CHECK(location_preference IN (0,1))');
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'onboarding_complete')) db.exec('ALTER TABLE users ADD COLUMN onboarding_complete INTEGER NOT NULL DEFAULT 1');
  if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'email_verified')) db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS account_tokens (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset')), expires_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS account_tokens_user ON account_tokens(user_id, purpose);`);
  if (!db.prepare("PRAGMA table_info(sessions)").all().some(c => c.name === 'selected_business_id')) db.exec('ALTER TABLE sessions ADD COLUMN selected_business_id TEXT REFERENCES businesses(id)');
  let business = db.prepare('SELECT id FROM businesses WHERE slug=?').get('charcuteria-barral');
  if (!business) {
    const id = getRandomUUID();
    db.prepare('INSERT INTO businesses(id,name,slug) VALUES (?,?,?)').run(id,'Charcutería Barral','charcuteria-barral');
    db.prepare('INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES (?,?,?,?,?,?)')
      .run(getRandomUUID(),id,'Visitas con sabor',8,0,'10% de descuento en tu próxima compra');
  }
  if (process.env.NODE_ENV !== 'production' && !db.prepare('SELECT id FROM businesses WHERE slug=?').get('cafe-demo')) {
    const id=getRandomUUID();
    db.prepare('INSERT INTO businesses(id,name,slug,theme) VALUES (?,?,?,?)').run(id,'Café del Barrio (demo)','cafe-demo','sage');
    db.prepare('INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES (?,?,?,?,?,?)').run(getRandomUUID(),id,'Visitas al café',6,0,'Un café de regalo');
  }
  return db;
}
